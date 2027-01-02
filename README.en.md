<p align="right">
  <a href="README.md"><img src="site/publico/img/br.svg" width="28" height="20" alt=""> Português</a>
  &nbsp;|&nbsp;
  <img src="site/publico/img/us.svg" width="28" height="20" alt=""> <b>English</b>
  &nbsp;|&nbsp;
  <a href="README.de.md"><img src="site/publico/img/de.svg" width="28" height="20" alt=""> Deutsch</a>
</p>

# Hmail

A new webmail, designed for mailcow. It runs in a separate container and talks to mailcow only through standard protocols (IMAP, SMTP, ManageSieve, CardDAV and CalDAV), without changing anything in it.

**Version 0.29.0.** Free and open source, under the [MIT](LICENSE) license. Overview, user guide and installation guide: <https://hmail.henrique.tec.br/en/>

> [!IMPORTANT]
> **Found a problem or have an idea?** Write on the feedback board on our site: **<https://hmail.henrique.tec.br/en/feedback/>**
>
> That is the only place where we take reports. No account needed: just your name and an email. GitHub issues are turned off, and the project does not accept pull requests.

**[Try the demo](https://hmail.henrique.tec.br/demo?l=en)**, no sign-up needed: a mailbox of your own, with fictional data. It runs in your browser, and nothing you write is sent.

![Inbox](site/publico/img/en/entrada.webp)

![Compose](site/publico/img/en/escrever.webp)

![Conversation with an attachment](site/publico/img/en/conversa.webp)

![Dark theme](site/publico/img/en/tema-escuro.webp)

![Calendar](site/publico/img/en/agenda.webp)

![Tasks](site/publico/img/en/tarefas.webp)

![Notes](site/publico/img/en/notas.webp)

![Security](site/publico/img/en/seguranca.webp)

![Administrator panel](site/publico/img/en/painel-servidor.webp)

The code, its comments, the tests and the server log are in Brazilian Portuguese. The interface, the emails Hmail sends and the site are in Portuguese, English and German.

## How it works

| Part | Where | What it does |
|---|---|---|
| Server | `servidor/` (Go) | Sign-in by domain, synchronization, actions, sending, contacts and image proxy |
| Filters | mailcow (Sieve) | Each person's rules, stored and run by mailcow itself |
| Interface | `interface/` (React + TypeScript) | Everything the person sees; it is embedded in the server |
| Index | MySQL 8 or MariaDB 10.11 | Headers, conversations, label colors and profiles (name, photo, signatures, security email), two-step verification and passkeys, the notes, the queue of scheduled messages and the panel settings. If it is deleted, the messages are rebuilt from mailcow; the rest is lost |

- **Label = IMAP folder.** A message with two labels has a copy in two folders; Hmail shows only one and keeps read, star and deletion the same in all of them. It also appears in Outlook and on the phone.
- **Nothing is lost when archiving:** the last copy is never deleted, it goes to `Archive`. Before deleting a copy, Hmail checks on the server that another one exists.
- **Real time:** Dovecot reports changes in all folders (NOTIFY). A round every 20 seconds, while someone is using Hmail, covers missed notices and reconnects frozen connections.
- **New message notice:** each person turns on the desktop notification and the sound in *Settings > General*, in each browser. It works with Hmail open in a tab and requires HTTPS.
- **Conversations or individual messages:** each person chooses in *Settings > General* or in Quick settings.
- **Quick settings (gear):** density, theme, inbox type (default, important, unread or starred first, priority inbox and multiple inboxes), reading pane on the right or below, and conversation view.
- **Importance:** a simple rule, with no artificial intelligence. Important means it comes from someone the person has written to, or from a conversation they take part in, except mailing lists and automatic notices. Marking or unmarking also applies to the next messages from that sender. It exists only in Hmail and doesn't appear in Outlook.
- **Password:** it is encrypted in the session with a key that depends on the browser's cookie and on `HMAIL_SEGREDO`.
- **HTML email is treated as hostile:** sanitizing (DOMPurify), a frame without scripts and CSP. External images only load with permission and always through Hmail's proxy.

## Language

Hmail opens in the language of the browser: Brazilian Portuguese, English or German, and English for anyone who uses another language. Each person can choose one in *Settings > General*, and the choice follows the account. The emails Hmail sends (codes, links and notices) use the same language.

The interface texts are in Portuguese in the code, inside `tr()`, and the translations are in `interface/src/en.ts` and `interface/src/de.ts`. When you add a text, add both translations: `node teste/idiomas.mjs` points out what is missing.

## Administrator panel

It is at `/admin`, at any Hmail address, with its own accounts (separate from the mailboxes).

- **First access:** the panel asks for a code that only appears in the container's log. In Portainer: container `hmail` > *Logs*. It changes at every restart and stops working once the first administrator is created.
- **What you set up:** domains and the webmail address of each one, mail server (IMAP, SMTP, filters and contacts), mailcow API, the sender of the recovery emails and other administrators. Each item has a button to test it before saving, and what you save applies right away, without restarting.
- **Accounts:** shows who uses Hmail and who turned on two-step verification, disconnects an account from all devices and, with *Turn off protection*, removes a person's verification or passkeys, for example when they no longer have the phone or the codes. Mailboxes and quotas stay in mailcow.
- **My profile:** each administrator has a first name, last name, photo and, if they want, a recovery email. Two-step verification, passkeys and the panel password are there too, separate from those of the mailbox.
- **Administrators:** one administrator can turn off another's protection. Creating, removing and turning off ask for the password again if the last proof is more than 15 minutes old.
- **The panel takes precedence over the compose file.** The `HMAIL_*` variables are the starting point; after the first *Save*, changing IMAP or domains in the compose file has no effect. The *Overview* shows where the configuration comes from, with buttons to store in the panel what came from the compose file and to go back to it.
- **Secrets:** the API key and the password of the sending mailbox are encrypted in the database with `HMAIL_SEGREDO` and never go back to the screen. If `HMAIL_SEGREDO` changes, Hmail doesn't start until the old one is back or the row in the `ajustes` table is deleted.
- **Lost the panel password?** Click *Forgot password?* on the panel sign-in screen, if you set a recovery email. Without one, run `docker exec hmail /hmail esquecer-admins` and open `/admin`: a new code appears in the log. The list of administrators starts over, with their profiles and protections; the settings don't change.

Only these stay in the compose file: the database details (`DBSERVER`, `DBPORT`, `DBNAME`, `DBUSER` and `DBPASSWD`), `HMAIL_SEGREDO`, `HMAIL_ESCUTA` and `HMAIL_COOKIE_SEGURO`.

## Attachments

- Each attachment has a card with a thumbnail of its first page. Clicking it opens the full-screen viewer: pages, zoom, search in PDFs, printing and arrows to move between attachments.
- Clicking an image in the body of the message also opens it in the viewer, unless it is a link.
- It shows PDF (including password-protected ones), images, Word (`.docx`), Excel (`.xlsx`), CSV, text, video and audio. Other types offer the download.
- Everything is opened in the person's browser; no file goes to outside services. Scripts inside PDF, HTML, SVG or documents don't run.
- Hmail doesn't look for viruses: that is up to the mail server.

## Compose

- A window in the corner (up to three side by side, minimize, full screen), replies inside the conversation, forwarding with attachments, formatting, links, emojis, images in the text, signatures and recipient suggestions.
- **Drafts** save themselves in mailcow's drafts folder and can be continued in Outlook or on the phone, and vice versa.
- **Undo Send:** the message waits 5 to 30 seconds before it leaves (each person chooses, or turns it off). If the container stops in that interval, it sends what is pending before shutting down; that is why the compose file has `stop_grace_period: 50s`.
- **Already replied?** In the list without conversation view, an arrow before the name shows what the person has replied to, and another one what they forwarded. It also works for replies sent from Outlook or a phone.
- **Send & archive:** an optional button in replies that also takes the conversation out of the Inbox.
- **If the server refuses it**, the message goes back to the drafts and the person sees the reason.
- **Schedule send:** in the arrow next to Send. The message stays in *Scheduled* and leaves at the set time, even with Hmail closed in the browser. For that, the password is encrypted in the database with `HMAIL_SEGREDO` until it is sent, and deleted afterwards.
- **Vacation responder:** in *Settings > General*, with a first and a last day. mailcow answers, at most once every 4 days to each person, and mailing lists and spam get nothing.
- **Contacts next to your mail:** who takes part in the open conversation, each person's details and recent messages. From there you write, create an event, edit or save the contact.
- **Sender (From):** each person registers in *Settings > Profile* the other addresses they can use. Postfix decides whether they may: in the mailcow alias, select the permission to send as it.
- Attachments: up to 25 MB per message.

## Calendar

- **It is mailcow's calendar.** Events, tasks and colors live in SOGo (CalDAV): what changes in Hmail appears on the phone, in Outlook and in SOGo, and vice versa. Each mailbox needs DAV access.
- **Views:** day, 4 days, week, month, year and schedule, with search, several calendars, colors, contacts' birthdays and holidays (United States, Germany or Brazil, depending on the language). The day's calendar also opens next to the emails.
- **Events:** drag to create, move and resize; recurrence (this one, this and following, all), time zone, location, meeting link and reminders. *More options* opens the event in full screen, with a formatted description and the *Find a time* tab.
- **Invitations:** guests get an email that calendar apps recognize, and their replies are recorded in the event. In a received invitation, *Yes*, *Maybe* and *No* are in the message itself. Between accounts of the same mailcow, guests' busy times are shown. Without *See guest list*, guests don't see each other in Hmail or in the invitation; in SOGo and on phones, colleagues of the same mailcow still do.
- **External calendars:** by iCal (`.ics`) address, read-only. The address is encrypted in the database.
- **Reminders:** on screen, with Hmail open in a tab; by email, always (mailcow sends them, and only the first one of each event counts).
- **Full-screen tasks:** several lists side by side, with subtasks, stars, deadlines, repetition, printing and keyboard shortcuts. Drag to change the order or the list. Next to your mail, tasks are written right in the list, and <kbd>Enter</kbd> opens the next one. They can also be created from an email. Those with a date appear in the calendar. On the phone and in SOGo, each list shows up as a calendar; the deadline is only shown in Hmail.
- **Booking pages:** a link where anyone books a free time, without an account. They confirm with a code sent to their email and get a link to reschedule or cancel. Busy times aren't offered, and nobody sees why.
  - Bookings go to the *Appointments* calendar, which Hmail creates and shares only with the mailbox that sends its codes. The main calendar isn't shared, and no password is stored. Turning off the last page ends the sharing.
  - It needs the sender set in the panel. If its mailbox was created by Hmail, DAV access is turned on automatically; otherwise, turn it on in mailcow.
  - The data of whoever booked is deleted from Hmail 90 days after the appointment. The event stays in the calendar.

## Notes

- **In the panel or in full screen:** formatted text, lists with items inside items, colors, backgrounds, images, drawings, their own labels, pinning, archiving, search with filters and keyboard shortcuts. Each note is saved as you type.
- **Where they live:** in Hmail's MySQL, because mailcow has no place to keep notes. They are part of the database backup and don't show up in other programs.
- **Reminders:** they are mailcow tasks (CalDAV), so they also show up on your calendar and phone.
- **Sharing:** only between accounts of the domains Hmail serves. Whoever receives a note can change it; color, labels, reminder and archive belong to each person. Changes made at the same time to different items of a list are merged. Each person can refuse notes from others.
- **Images:** they are re-encoded on the server on arrival and only open for the people in the note. Up to 20 per note and 300 MB per account.
- **Going back:** the last 50 versions of each note. The trash deletes for good after 7 days.

## Account security

Each person manages their own in *Settings > Security*. Changing something there asks for the password again if the last proof is more than 15 minutes old.

- **Two-step verification:** a 6-digit code from any authenticator app (TOTP), with ten single-use recovery codes. Each app code also works only once. After five errors the person starts again from the password, and there is a limit of ten errors per account every 15 minutes.
- **Trusted devices:** whoever ticks the option doesn't enter the code in that browser for 30 days. Changing the password or disconnecting a device removes trust from all of them.
- **Passkeys:** they sign in with one click and count as both steps, because the passkey always checks who the person is. They need HTTPS and only work at the address where they were created.
- **What is stored because of passkeys:** mailcow only opens the mailbox with the password, and people using a passkey don't type it. So, while someone has a passkey, the mailbox password is kept in the database, encrypted with `HMAIL_SEGREDO`. It is deleted when the last passkey is removed. Anyone with both the database **and** the secret can read it: keep them in separate places.
- **Reminder:** people who haven't turned on verification see a card in the inbox once a week.
- **It applies to Hmail only.** Outlook, phones and other programs still sign in to mailcow with just the password.
- **If `HMAIL_SEGREDO` changes,** authenticator apps, recovery codes and passkeys stop working. The administrator unlocks each person in *Accounts > Turn off protection*.

## Profile, themes and shortcuts

- **Profile:** photo, name and sending addresses. The password, security email and connected devices are in *Settings > Security*. The photo is shown to people who use this Hmail; it isn't sent with the email.
- **Security email:** the address of another account, confirmed with a code. It is kept in mailcow's own recovery field (`pw_recovery_email`).
- **Forgot password?** The person enters their security email and gets there a link and a code to create another password. They are valid for 15 minutes and only once. If no account registered that address, the screen says so. This lets someone find out whether an address is a security email; in exchange, each IP can only make 10 requests per hour.
- **Changing the password** changes the mailbox password in mailcow. Dovecot keeps the old one for up to 5 minutes, so Outlook and the phone may still sign in with it during that time.
- **Themes:** default, dark, automatic, 16 colors, 14 drawings (five change with the time of day), 13 photos and up to 10 photos of the person's own.
- **Keyboard shortcuts**, off until the person turns them on in *Settings > General*.

The [installation guide](https://hmail.henrique.tec.br/en/install/#senhas) shows how to turn on password change and recovery.

## Search and filters

Search understands operators in English, German or Portuguese: `from:`, `to:`, `cc:`, `subject:`, `has:attachment` (or `pdf`, `spreadsheet`, `document`, `image`, `video`, `zip`), `filename:`, `larger:5M`, `smaller:`, `after:2026/12/01`, `before:`, `newer_than:7d`, `older_than:`, `in:`, `label:`, `is:unread`, `list:`, `"phrase"`, `-exclude`, `OR`, `( )` and `{ }`. Headers, attachment names and the beginning of the text come from the index; the rest of the text comes from mailcow's own search.

If a folder is deleted and created again with the same name, even by another program, Hmail checks that mailcow's text search finds all of its messages and repairs the ones left out.

A filter is a search plus what to do with the messages that arrive. It becomes a Sieve script called `hmail` in the person's mailbox:

- It works with Hmail closed and applies to Outlook and the phone.
- **Forwarding:** in *Settings > Forwarding*, a person can send a copy of all incoming mail to another address and choose what happens to the copy that stays: keep it in the Inbox, mark it as read, archive it or delete it. *Don't forward messages marked as spam* is on by default.
- **Only confirmed addresses:** every address, in forwarding or in a filter, must be confirmed with a code sent to it. Asking for the code requires the password if the last proof is more than 15 minutes old. Older filters that already forwarded keep working. The code is sent by the sender of the recovery emails, set in the panel, under *Passwords*.
- **Notice:** when forwarding starts, the person gets an email and a banner stays at the top of the screen for 7 days. Forwarding set up in SOGo doesn't go through this confirmation; the screen shows where it goes.
- The script that was already active (SOGo's vacation and rules) is included, not replaced. If the person saves preferences in SOGo, it takes Hmail's place, and **the filters stop until they open Hmail again**.
- **Bringing rules from SOGo:** in Settings > Filters, a button moves SOGo's vacation reply, forwarding and filters into Hmail. The person sees first what comes and what stays. The `sogo` script is not changed: Hmail includes a copy of it without what was brought in (`hmail-resto`), and it can be undone.
- Spam still goes to Spam, unless the filter says never to send it there.

## Sign-in by domain

Each webmail address is connected to a domain, in the panel or in `HMAIL_DOMINIOS` (`webmail.example.com=example.com|Company Name`). At `webmail.example.com`, `user1` signs in as `user1@example.com`. An address that isn't registered is refused.

## Development

1. Copy `docker-compose.exemplo.yml` to `docker-compose.yml` and change the `TROQUE_*` values.
2. Start it with `docker compose up -d --build`.

The test mailcow is in `teste/mailcow` (version 2026-12a, internal ports only):

```
cd teste/mailcow
docker compose up -d --no-deps netfilter-mailcow unbound-mailcow mysql-mailcow redis-mailcow memcached-mailcow postfix-tlspol-mailcow dockerapi-mailcow php-fpm-mailcow sogo-mailcow rspamd-mailcow dovecot-mailcow postfix-mailcow nginx-mailcow
```

Always use this list: an `up` without it would also start the antivirus and the watchdog.

The tests are in `teste/`. The [Portuguese README](README.md#testes) has the table with what each one checks; several of them **delete everything** in the test mailboxes.

## Site

It is in `site/`: static pages in an nginx, in Portuguese, English (`site/publico/en/`) and German (`site/publico/de/`), with the header and the footer in `site/partes/`. To see it: `docker build -t hmail-site:dev -f site/Dockerfile . && docker run --rm -p 20002:8080 hmail-site:dev`.

The first visit opens in the language of the browser. If it is none of the three, the country reported by Cloudflare decides. The flags in the header change the language, and the choice is remembered.

## Before going to production

- **mailcow's blocking (netfilter):** all sign-ins arrive with Hmail's IP. On the same server that IP is private and mailcow ignores it. On separate servers, allow Hmail's IP in Fail2ban, otherwise a few wrong passwords block everyone. Hmail has its own limit: 8 errors per account and 20 per IP every 15 minutes, which you can change or turn off in *Security*, in the panel.
- **Reverse proxy and Cloudflare:** in the panel, open *Security* through the public address, click *Detect* and save, so the limit applies to each person and not to the proxy.
- Remove the `*_CERTIFICADO_INSEGURO` options and `HMAIL_COOKIE_SEGURO: "nao"`.
- Hmail needs to reach Postfix on port 465 (sending) and Dovecot on port 4190 (filters). The panel has a test for each one.
- **Contacts and calendar:** each mailbox needs DAV access turned on in mailcow. Without it, email works, but contacts and the calendar don't.
- **mailcow API:** it only accepts allowed IPs.
- DNS and an HTTPS certificate for each webmail address.
- Quota: each extra label counts the size of the message again.

## Contributing

- **Problems, ideas and improvements:** on the [feedback board](https://hmail.henrique.tec.br/en/feedback/). Remove real addresses and names before writing.
- **Code:** view it, clone it, fork it and change it as you like. The project does not accept pull requests: if you want something in Hmail, tell us on the board.
- **Security flaw:** don't write it on the board. Report it privately at <https://henrique.tec.br>.
- **Donations:** PayPal, Pix or Mercado Pago, at <https://hmail.henrique.tec.br/en/#doar>.

## License

[MIT](LICENSE). The Outfit and Roboto fonts are under the SIL Open Font License 1.1 (texts in `site/publico/fontes/`), and the Material Symbols icons under Apache 2.0. Hmail is an independent project, not affiliated with the mailcow team.

## Known limits

- `go-imap` v2 is still in beta; the version is pinned in `go.mod`.
- Search doesn't read the content of attachments, only their names.
- There are no artificial intelligence features.
- Notifications depend on an open tab and don't appear on Android.
- Undoing a deletion puts the conversation back in the Inbox with the labels on all its messages.
