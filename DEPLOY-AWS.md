# Deploying DJs HRMS on AWS Lightsail

One small Ubuntu server runs the app (Node.js), the database (MySQL) and Nginx in front, so the
system opens at `http://<server IP>`. It takes about 30 to 45 minutes.

Commands in grey boxes are run on the server, one box at a time. Text in `<angle brackets>` is
something you replace.

## 1. Create the server (Lightsail console)

1. Open the AWS console, search **Lightsail**, and click **Create instance**.
2. Region: the closest one, for example **Asia Pacific (Singapore)**.
3. Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
4. Plan: the **1 GB RAM** plan (512 MB is too small for MySQL and Node together). Check the
   monthly price shown on the page.
5. Name it `djs-hrms` and click **Create instance**. Wait until it says **Running**.
6. **Networking** tab of the instance: **Create static IP** and attach it to `djs-hrms`, so the
   address does not change after a restart. Write the IP down.
7. In the same tab, the IPv4 firewall must allow **SSH (22)** and **HTTP (80)**. Both are there
   by default. Add **HTTPS (443)** only if you set up a domain later.

Open the server terminal with **Connect using SSH** (the terminal icon on the instance).

## 2. Install Node.js, MySQL, Nginx and pm2

```bash
sudo apt update && sudo apt -y upgrade
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs mysql-server nginx git build-essential
sudo npm install -g pm2
node -v && mysql --version && nginx -v
```

Add 1 GB of swap so `npm install` never runs out of memory:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. Create the database user

Choose a strong database password and put it in place of `<DB password>` (twice in this guide).

```bash
sudo mysql -e "CREATE DATABASE IF NOT EXISTS ERP; CREATE USER IF NOT EXISTS 'hrms'@'localhost' IDENTIFIED BY '<DB password>'; GRANT ALL PRIVILEGES ON ERP.* TO 'hrms'@'localhost'; FLUSH PRIVILEGES;"
```

## 4. Get the code

```bash
cd ~
git clone https://github.com/keiilo/DJs-Human-Resource-Management.git hrms
cd hrms
npm install --omit=dev
chmod +x update.sh
```

## 5. Settings (.env)

The README lists the default account passwords, and the repository is public, so **set your own
passwords here before the first start**. Each needs at least 8 characters.

```bash
cat > .env <<EOF
PORT=3000
SESSION_SECRET=$(openssl rand -hex 32)
DB_HOST=localhost
DB_PORT=3306
DB_NAME=ERP
DB_USER=hrms
DB_PASS=<DB password>
HR_REST_DAYS=0
NODE_ENV=production
COOKIE_SECURE=false
DEFAULT_ACCOUNTS=true
DEFAULT_ADMIN_PASSWORD=<admin password>
DEFAULT_STAFF_PASSWORD=<staff password>
DEFAULT_EMPLOYEE_PASSWORD=<employee password>
EOF
chmod 600 .env
```

`COOKIE_SECURE=false` keeps users signed in on plain `http://`. Change it to `true` after HTTPS
is set up (section 9).

## 6. Start the app with pm2

```bash
pm2 start npm --name hrms -- start
pm2 logs hrms --lines 20
```

The log should show `Default admin account: admin@djshrms.com / (password from .env)` and
`XianFire running`. Press `Ctrl+C` to leave the log (the app keeps running).

Start it again automatically after a server restart:

```bash
pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u $USER --hp $HOME
```

## 7. Nginx in front (port 80)

```bash
sudo tee /etc/nginx/sites-available/hrms > /dev/null <<'EOF'
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/hrms /etc/nginx/sites-enabled/hrms
sudo nginx -t && sudo systemctl reload nginx
```

Open `http://<server IP>` in a browser and sign in with `admin@djshrms.com` and the admin
password you set in `.env`.

## 8. Updating after a change

On your laptop: change the code, test it, then `git commit` and `git push`. On the server:

```bash
cd ~/hrms && ./update.sh
```

It pulls the new code, installs packages and restarts the app. The data in MySQL stays. People
who are signed in have to sign in again (sessions are kept in memory).

## 9. Optional: domain and HTTPS

With a domain whose **A record** points to the static IP:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo sed -i 's/server_name _;/server_name <your domain>;/' /etc/nginx/sites-available/hrms
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d <your domain>
cd ~/hrms && sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' .env && pm2 restart hrms --update-env
```

Allow **HTTPS (443)** in the Lightsail firewall first.

## Troubleshooting

| Problem | Check |
|---|---|
| Page does not open | `pm2 status` (hrms online?), `pm2 logs hrms`, Lightsail firewall has HTTP (80) |
| `502 Bad Gateway` | The app is not running: `pm2 restart hrms`, then `pm2 logs hrms` |
| `Access denied for user 'hrms'` | `DB_PASS` in `.env` is not the password from step 3 |
| Signed out right after signing in | `COOKIE_SECURE=false` is missing while the site is still `http://` |
| Database backup | `sudo mysqldump ERP > ~/erp-$(date +%F).sql` |
