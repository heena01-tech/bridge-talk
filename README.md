# BridgeTalk (C²B – Cross-Modal Communication Bridge)

BridgeTalk is a free, local-first web app built with plain HTML, CSS, JavaScript (ES modules), and Node.js + Express. It helps deaf, mute, and blind people communicate using your laptop's own microphone, camera, and speakers — with **no paid services and no AI API keys**.

> **Browser Note:** Use **Google Chrome** (or Microsoft Edge) on `http://localhost:3000` for live speech recognition (`SpeechRecognition`). All other features work in any modern browser.

## Install & Run

1. Open a terminal in this project folder.
2. Install the two small Node packages:
   ```bash
   npm install
   ```
3. Start the app:
   ```bash
   npm start
   ```
4. Open [http://localhost:3000](http://localhost:3000) in Google Chrome.

## Features

- **Device Check**: Check mic and camera permissions, pick your preferred microphone/camera, view a live mic meter and camera preview, test your speakers, and get clear fix steps if a device is blocked or busy.
- **Listen (Speech to Text)**: Live captions in English (US / India), Hindi, Telugu, and Spanish, lighter interim text, auto-restart, adjustable text size, Copy, Download `.txt`, and saved sessions.
- **Speak (Text to Speech)**: Voice, speed, and pitch controls, Pause / Resume / Stop, and editable Quick Phrases saved to `/data/phrases.json`.
- **Conversation Mode**: Two-person split screen ("Person A speaks" into live captions, "Person B types" spoken aloud), quick-reply chips, Swap Sides, Clear, saved history, and `.txt` export.
- **Sign to Text & Sound**: MediaPipe hand tracking on your webcam with a landmark overlay, built-in simple gestures (`Thumb_Up`, `Thumb_Down`, `Open_Palm`, `Victory`, `Pointing_Up`, `Closed_Fist`, `ILoveYou`), and a **Teach a sign** flow (~20 normalized samples saved in `/data/signs.json`, matched first). Requires holding a sign steady for ~0.6s to build a sentence.
- **Text to Sign**: Replays your taught signs word by word as an animated hand skeleton on a canvas, with a **Teach this sign** shortcut for missing words.
- **See (Text Reader)**: Voice-first camera snapshot or image upload OCR via Tesseract.js, read aloud automatically with full screen-reader support.
- **Emergency & Medical ID**: Six instant emergency cards with a flashing spoken alert every 7 seconds, a 2-second hold SOS siren + shareable GPS message, and a Medical ID saved in `/data/medical.json` and shown as a QR code.
- **Sound Alert**: Watches room volume via your microphone and triggers a visual banner + vibration on loud sounds, with an adjustable sensitivity slider.

## Folder Structure

```text
server.js              # Express server & JSON API
package.json           # Dependencies & npm start script
README.md              # This guide
data/                  # Auto-created JSON storage files
  phrases.json
  signs.json
  conversations.json
  medical.json
public/
  index.html           # Main app shell
  css/styles.css       # Paper & ink, charcoal, and high-contrast themes
  js/                  # Modular ES scripts per feature
```
