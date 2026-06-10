# Discord Shop Bot

This repository contains a Discord shop bot with legit checks, tickets, giveaways, and more.

## Quick start (local)

Install dependencies and run:

```bash
npm install
npm start
```

The bot reads the following environment variables (required):

- `BOT_TOKEN` — your Discord bot token
- `CLIENT_ID` — application ID (for registering slash commands)
- `GUILD_ID` — a test server ID to register guild commands quickly
- `STAFF_ROLE_ID` — role ID used for staff checks
- `PORT` — (optional) port for the health endpoint (default 3000)

Use `.env.example` as a template for local environment variables. Do not commit a real `.env` file.

## Deploy to Render

1. Create a new **Web Service** on Render.
2. Connect your GitHub/GitLab repository and choose the project folder.
3. Set the build command to `npm install` and the start command to `npm start`.
4. In the Render dashboard for your service, add environment variables: `BOT_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `STAFF_ROLE_ID`.
5. Ensure the health check path is `/` or `/health` (the app responds `ok`).
6. Deploy. Render will run `npm start` which starts the bot and a small HTTP health endpoint.

Notes: Render will keep the process alive; this repo's bot code requires a valid `BOT_TOKEN` to log in.

## Monitor with UptimeRobot

1. Create a new monitor (HTTP(s)).
2. Set the URL to your Render service URL (e.g. `https://your-service.onrender.com/`).
3. Set the check interval (e.g. every 5 minutes) and save.

UptimeRobot will ping the health endpoint and alert you if the service is down.

## Security

- Never commit `BOT_TOKEN` or other secrets to the repo. Use environment variables in Render.

## If something goes wrong

- Check Render logs for errors.
- Verify environment variables are set and correct.
- Locally, run `node bot.js` and watch the console for errors.
