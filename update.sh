#!/usr/bin/env bash
# Updates the server to the latest code on GitHub. Run on the server: ./update.sh
# The database is not touched; new tables and columns are added on start.
set -e
cd "$(dirname "$0")"
git pull --ff-only
npm install --omit=dev
pm2 restart hrms --update-env
echo "Updated. Check the log with: pm2 logs hrms --lines 30"
