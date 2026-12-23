# RicoTheDealer

Customers type a stock number or pick a car, add a driver's license and insurance card, and choose extended warranty or GAP. Rico sees every request at `/admin`.

## Put it online (Render)

1. Make an account at [render.com](https://render.com) and add a payment method. The free plan has no disk, so customer files would be lost.
2. Click this button and follow the steps. It reads `render.yaml`.

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/RicoTradez/ricothedealer)
3. Render asks for `ADMIN_PASSWORD`. Use 12 characters or more that you use nowhere else. Render makes `DATA_KEY` itself. Never change it: files saved with the old one can't be opened.
4. Open `your-site/admin`, sign in, and connect an authenticator app when it shows you the key. Do this right after launch.
5. Your phone number is already on the site. Change it or add an email under **My details**.
6. Under **Cars**, check each car's price and that it's still here, then switch it to "On site". Every car starts hidden.
7. Add your own web address in Render under Settings, Custom Domains.

## Before you take real customer documents

- Get the dealership's written OK: for the site, for using its name, and for collecting licenses here. The FTC Safeguards Rule covers most dealers that finance or lease, and the dealership has to approve and oversee where customer information is kept.
- Have the finance office confirm the coverage choices, the $85 and $37 fees, and the wording about warranty and GAP.

## How it treats customer files

This repository is public, so never put passwords, keys or customer files in it. The site keeps those on Render only.

- Requests and documents are encrypted on disk, and deleted after 30 days.
- The dashboard needs your password and a 6-digit code. `access.log` in the data folder records sign-ins, opened documents and deletions.
- There are no email or text alerts. Check the dashboard, or have customers use the "Text Rico" button after they send.
- Lost your authenticator phone? Delete `authenticator.enc` in the data folder and sign in again to set up a new one.

## Run it on a computer

Needs Node 20 or newer, with no packages to install.

    ADMIN_PASSWORD="pick-a-long-one" DATA_KEY="$(openssl rand -hex 32)" node server.js

Then open http://localhost:3000. Opening `public/index.html` without the server gives the preview, which never sends anything.
