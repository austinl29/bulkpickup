const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const Schedule = require('../public/schedule.js');

function buildMessage(result) {
  const active = result.scottsdale.concat(result.gilbert).filter(a => a.active);
  if (active.length === 0) {
    const upcoming = result.scottsdale.concat(result.gilbert)
      .filter(a => a.upcoming)
      .sort((a, b) => a.upcoming.daysOut - b.upcoming.daysOut)[0];
    if (!upcoming) return { title: 'Bulk Circuit', body: 'No schedule data found for today.' };
    return {
      title: 'Bulk Circuit — nothing today',
      body: `Next up: ${upcoming.city} ${upcoming.label} in ${upcoming.upcoming.daysOut}d (${Schedule.fmt(upcoming.upcoming.window.mon)}).`
    };
  }
  const parts = active.map(a => {
    const stateWord = a.active.state === 'live' ? 'LIVE' : 'scouting';
    return `${a.city} ${a.label} (${stateWord})`;
  });
  return {
    title: active.length > 1 ? 'Bulk Circuit — multiple options today' : 'Bulk Circuit — today\'s target',
    body: parts.join(' · ') + ' — open the app for destinations.'
  };
}

module.exports = async (req, res) => {
  if (process.env.CRON_SECRET) {
    const auth = req.headers['authorization'];
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
  }

  const subJson = process.env.PUSH_SUBSCRIPTION;
  if (!subJson) {
    res.status(200).json({ skipped: true, reason: 'PUSH_SUBSCRIPTION env var not set yet' });
    return;
  }

  const vapidPublic = process.env.VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:example@example.com';
  if (!vapidPublic || !vapidPrivate) {
    res.status(500).json({ error: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not configured' });
    return;
  }
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  let subscription;
  try {
    subscription = JSON.parse(subJson);
  } catch (e) {
    res.status(500).json({ error: 'PUSH_SUBSCRIPTION env var is not valid JSON' });
    return;
  }

  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/pickup-schedule-data.json'), 'utf8'));
  const result = Schedule.computeAll(data, new Date());
  const message = buildMessage(result);

  try {
    await webpush.sendNotification(subscription, JSON.stringify({ ...message, url: '/' }));
    res.status(200).json({ sent: true, message });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
};
