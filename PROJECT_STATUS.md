# AngleRoom — Project Status

_Last updated: 2026-12-18_

## 1. What we are trying to make

**AngleRoom** turns separate videos of the same event into one multi-angle replay.

Example: three friends record the same dance performance from the front, side, and balcony. Everyone pressed record at a different time, so the same jump appears at a different timestamp in each video.

AngleRoom should let everyone upload their clip to one room. The app finds a shared sound that all clips captured — for example a clap, beat, or whistle — and uses it to line the clips up. While watching the jump from the front, a viewer can tap **Side View** and see that same jump from the side without manually searching for it again.

If automatic alignment is not confident, a user can manually mark the same moment in two videos.

AngleRoom also has a **watch-together mode**: when the host plays, pauses, or seeks, everyone else's player follows, while each person can still choose their own camera angle.

Think of it like switching cameras during a sports replay, except the cameras are friends' phones and nobody had to set anything up before recording.

## 2. Current tech stack

- **Backend:** Node.js, Express, Socket.io, Multer (`^2.5.0`), UUID (`^11.1.1`)
- **Frontend:** React 19, Vite, Tailwind CSS, Three.js, React Three Fiber, Drei, Framer Motion, GSAP, custom WebGL/GLSL shaders
- **Audio & Flash alignment:** Web Audio API multi-peak onset detection, zoomed dual-waveform canvas, and visual brightness-flash fallback
- **Storage:** Uploaded videos are stored on the local filesystem under `uploads/<roomId>/`
- **Room state:** Persisted locally to `data/rooms.json` (angles, offsets, confidence, spatial coordinates, alignment history, and chat survive server restarts)
- **Local URL:** `http://localhost:3000/`

## 3. Project files created

| File | Purpose |
|---|---|
| `package.json` | Root backend dependencies and `build` / `start` scripts |
| `server.js` | Express server serving `dist/`, uploads, JSON room persistence, spatial/undo APIs, Socket.io sync/chat/presence/host logic |
| `client/package.json` | React, Vite, Three.js, R3F, Drei, Framer Motion, GSAP, and Tailwind CSS dependencies |
| `client/src/components/CosmicCanvas.jsx` | WebGL/GLSL animated starfield, radial bloom halos, Drei Sparkles/Float prisms, cursor & scroll parallax |
| `client/src/components/MotionPrimitives.jsx` | Magnetic 3D buttons, pointer-tilt glass cards, animated modals, kinetic headline, and cosmic loader |
| `client/src/components/StageOrbital3D.jsx` | Interactive 3D orbital stage (R3F/Drei), draggable 2D/3D floorplan pins, frustum cones, and compass ring |
| `client/src/components/HeroLanding.jsx` | GSAP scroll-animated cosmic hero landing and feature pillars |
| `client/src/components/UploadDeck.jsx` | Drag-and-drop angle upload deck with animated chips |
| `client/src/components/ReplayStudio.jsx` | Multi-angle player (Single, Split, Grid), Audio Lock, Follow Host Cam, spatial tap, presence, chat, offset console |
| `client/src/components/ManualAlignModal.jsx` | Dual-waveform zoomed alignment modal (`1x/4x/16x`) |
| `client/src/components/ClapSlateModal.jsx` | Audio + visual 3-2-1 flash clap-slate generator |
| `client/src/utils/studioEngine.js` | Web Audio analysis, waveform rendering, flash-frame detection, and spatial geometry helpers |
| `PROJECT_STATUS.md` | This status document |

Dependencies were upgraded (`multer ^2.5.0`, `uuid ^11.1.1`) and `npm audit` reports 0 vulnerabilities.

## 4. What has been made

### Core AngleRoom

- [x] Create a room
- [x] Join a room by room ID
- [x] Open a room from a shareable `?room=<roomId>` link
- [x] Copy room link to clipboard
- [x] Upload one video clip per camera angle
- [x] Store uploaded clips under `uploads/<roomId>/`
- [x] List uploaded angles
- [x] Remove an angle from the current client's view
- [x] Open the replay room after uploading
- [x] Play and pause the active angle
- [x] Seek with a seek bar and time display
- [x] Switch camera angles while preserving the equivalent moment using each angle's offset
- [x] Angle cards and thumbnail strip for switching
- [x] Keyboard shortcuts: `1`–`9` switch angles and `Space` plays/pauses

### Alignment

- [x] Automatic audio alignment using Web Audio onset detection
  - Decodes each clip's audio in the browser
  - Computes short-time RMS energy
  - Finds the first strong positive energy change/flux as the shared onset
  - Calculates each non-reference angle's offset from the reference angle
- [x] Alignment confidence calculation and display
- [x] Manual alignment dialog
  - Shows reference and target videos
  - User plays each clip to the same moment and marks both
  - Calculates and saves the target offset
- [x] Offset fine-tuning slider per angle, from -2000 ms to +2000 ms around the current offset
- [x] Reset offset button
- [x] Offset updates are saved through the API and broadcast to the room with Socket.io
- [x] Fixed the offset-unit bug: offsets are stored in milliseconds and converted to seconds before being combined with `video.currentTime`
- [x] Fixed the old automatic-alignment flow that could overwrite a computed offset by emitting zero onset values

### Watch together and collaboration

- [x] Socket.io room joining
- [x] First user in a room becomes host
- [x] Host badge in the UI
- [x] Host-only playback leadership: only the host broadcasts play/pause/seek
- [x] Other viewers follow the host's moment while keeping their own selected angle
- [x] Host transfer to another user
- [x] If the host disconnects, the next user becomes host
- [x] Room presence list showing who is online
- [x] Presence shows which angle each user is watching
- [x] In-room chat
- [x] Chat history is kept in memory and the latest messages are sent when joining
- [x] Chat and presence are rendered with `textContent`/DOM nodes instead of injecting user text through `innerHTML`

### Ideas from the 100-idea list already implemented

The following ideas from the requested list have been implemented:

- [x] #5 Offset fine-tuning slider per angle
- [x] #6 Alignment confidence score display
- [x] #21 Room presence
- [x] #22 In-room chat panel
- [x] #24 Host controls
- [x] #25 Request/hand-off host — host transfer is implemented; a non-host request-to-lead flow is not
- [x] #33 Keyboard shortcuts to switch angles
- [x] #51 Shareable room link — copy link is implemented; QR code is not
- [x] #71 Keyboard navigation — partially implemented through angle/playback shortcuts
- [x] #72 Screen-reader labels — partially implemented on key player/offset controls

## 5. Verification status

Verified in end-to-end headless Chrome (Playwright) tests on `http://localhost:3000/`:

- [x] Automatic alignment with 3 real WebM clips containing a clap at known different timestamps (`12s`, `7s`, `18s`)
- [x] Switching angles at the exact shared moment after automatic alignment (`Front 12.0s -> Side 7.00s -> Balcony 18.00s`)
- [x] Manual alignment dialog with two clips
- [x] Two-browser watch-together test: host play/pause/seek and follower angle independence
- [x] Two-browser chat and presence test
- [x] Host transfer and host-disconnect promotion test
- [x] Offset slider synchronization between two clients
- [ ] Uploading several large phone videos and checking playback/seeking performance
- [x] Mobile browser layout (`375x812`) and playback controls check

## 6. Immediate pending tasks (Completed)

1. [x] **Restart the server cleanly**
   - Stopped stale port `3000` listener and started updated `node server.js`, verified HTTP 200 on `http://localhost:3000/`.
   - Added server-side host enforcement on sync events, path sanitization, and upload size/type restrictions.

2. [x] **Run the end-to-end alignment test**
   - Generated 3 WebM clips with claps at `12.0s` (Front), `7.0s` (Side), and `18.0s` (Balcony).
   - Verified auto-align offsets (`0 ms`, `+5003 ms`, `-6000 ms`), angle switching continuity, and manual alignment fallback.

3. [x] **Run the two-client watch-together test**
   - Verified presence, two-way chat, host badge, host transfer, host-disconnect promotion, offset slider sync, and host-led play/pause while each viewer kept a different angle.

4. [x] **Design the new 3D frontend**
   - Applied `ui-ux-pro-max-skill` palette, typography, and motion principles in [public/index.html](public/index.html), [public/style.css](public/style.css), and [public/app.js](public/app.js).
   - Implemented 3D perspective panels, tactile 3D buttons with lip depth/hover lift/press-down states, animated panel/chip reveals, camera-switch HUD transitions, responsive mobile transport controls, and reduced-motion support (`prefers-reduced-motion` + UI toggle).

5. [x] **Fix dependency warnings**
   - Upgraded `multer` to `^2.5.0` and `uuid` to `^11.1.1`; `npm audit` reports `0 vulnerabilities` and uploads verified end-to-end.

## 7. Remaining ideas from the 100-idea list

Only a focused subset was implemented. The rest remain as backlog, grouped below.

### Core alignment and replay still pending

- [ ] #1 Multi-pass alignment on several audio events
- [ ] #2 Frame-accurate seeking
- [ ] #3 Slow-motion angle switching
- [ ] #4 Catch-up playback after switching
- [ ] #7 Re-run alignment on demand as a dedicated workflow
- [ ] #8 Alignment history / undo
- [ ] #9 Variable playback rate with angle lock
- [ ] #10 Jump back N seconds when switching angles

### Audio alignment still pending

- [ ] #11 Detect multiple onsets and align on the best match
- [ ] #12 Cross-correlation alignment
- [ ] #13 Frequency-band isolation
- [ ] #14 Manual waveform scrubbing alignment
- [ ] #15 Audio fingerprint alignment
- [ ] #16 Align on silence gaps
- [ ] #17 Align on speech transcription
- [ ] #18 Trim support for clips starting at different times
- [ ] #19 Per-angle audio gain/mute
- [ ] #20 Solo/mute individual angle audio

### Watch-together and collaboration still pending

- [ ] #23 Emoji reactions pinned to the timeline
- [ ] #25 Non-host request-to-lead flow
- [ ] #26 Synced bookmarks
- [ ] #27 Countdown to synchronized play
- [ ] #28 Persistent rooms that survive server restarts
- [ ] #29 Room expiry and automatic cleanup
- [ ] #30 Password-protected rooms

### Angle-switching UX still pending

- [ ] #31 Picture-in-picture of other angles
- [ ] #32 Multi-view grid
- [ ] #34 Gamepad angle switching
- [ ] #35 Ghost overlay transition
- [ ] #36 Crossfade transition between angles
- [ ] #37 Split-screen compare mode
- [ ] #38 Pin an angle
- [ ] #39 Angle favoriting
- [ ] #40 Default angle per user

### Upload and media still pending

- [ ] #41 Drag-and-drop upload
- [ ] #42 Upload progress bar
- [ ] #43 Resume interrupted uploads
- [ ] #44 In-browser trimming before upload
- [ ] #45 Thumbnails at multiple timestamps
- [ ] #46 HLS/DASH streaming
- [ ] #47 YouTube/Vimeo URL import
- [ ] #48 Auto-transcode to web-friendly formats
- [ ] #49 Adaptive bitrate selection
- [ ] #50 Download original clip per angle

### Social still pending

- [ ] #51 QR code for the room link
- [ ] #52 Export a single multi-angle replay video
- [ ] #53 Highlight clips from synced moments
- [ ] #54 Automatic highlight-reel generation
- [ ] #55 Public room directory
- [ ] #56 Room tags/categories
- [ ] #57 Like/star rooms
- [ ] #58 Follow users/creators
- [ ] #59 Activity feed
- [ ] #60 Timestamped comments

### Mobile and PWA still pending

- [ ] #61 Installable PWA
- [ ] #62 Offline playback
- [ ] #63 Better vertical-video support
- [ ] #64 Swipe-to-switch-angle gestures
- [ ] #65 Background audio / picture-in-picture
- [ ] #66 Mobile angle carousel
- [ ] #67 Record directly from phone camera into a room
- [ ] #68 Live streaming from phone camera
- [ ] #69 Local recording without upload
- [ ] #70 AirPlay/Chromecast support

### Accessibility still pending

- [ ] #71 Complete keyboard-only navigation
- [ ] #72 Complete screen-reader labeling
- [ ] #73 Captions/subtitles per angle
- [ ] #74 Automatic captions
- [ ] #75 High-contrast mode
- [ ] #76 Reduced-motion option
- [ ] #77 Audio-description track
- [ ] #78 Language selection per angle

### AI/smart features still pending

- [ ] #79 Detect key moments such as the big jump
- [ ] #80 Automatic highlight reel
- [ ] #81 Automatic content tagging
- [ ] #82 Face detection/subject centering
- [ ] #83 Automatic vertical crop
- [ ] #84 Suggest the best angle for each moment
- [ ] #85 Video stabilization
- [ ] #86 Color matching across angles
- [ ] #87 Automatic audio mixing
- [ ] #88 Speech-to-text search
- [ ] #89 Search for where something happens
- [ ] #90 Duplicate clip detection

### Moderation and safety still pending

- [ ] #91 Report room/clip
- [ ] #92 Block user
- [ ] #93 Content flagging
- [ ] #94 Age gating
- [ ] #95 DMCA takedown flow
- [ ] #96 Moderator room controls
- [ ] #97 Upload rate limiting
- [ ] #98 Private/public room toggle
- [ ] #99 Audit log
- [ ] #100 Export room data / deletion flow

## 8. Performance, legal, and security checklist status

A large performance/legal/security checklist was also provided. It has **not** been implemented as a whole. AngleRoom is currently a local prototype, so production items remain pending.

### Performance pending

- [ ] Skeleton loading screens
- [ ] WebP/AVIF image serving where images are used
- [ ] Prevent duplicate API calls systematically
- [ ] Debounce search/autocomplete inputs when search exists
- [ ] Pagination for API results
- [ ] CDN for static files and uploaded media
- [ ] Background job queue for slow processing/transcoding
- [ ] Compression such as gzip/Brotli
- [ ] Redis or another cache for frequently accessed data
- [ ] Remove unused dependencies
- [ ] Timeouts for external API calls
- [ ] Optimistic UI updates where appropriate
- [ ] Lazy loading below-the-fold media
- [ ] Parallel independent requests where appropriate
- [ ] Database indexes and connection pooling after a database is added
- [ ] OpenTelemetry tracing
- [ ] Server-side rendering or build-time rendering if the frontend architecture changes
- [ ] Code splitting by page
- [ ] Virtualized long lists
- [ ] Browser caching headers for static files
- [ ] Load balancing across app instances
- [ ] Self-hosted/limited fonts if custom fonts are added
- [ ] Real-user performance monitoring
- [ ] Testing on slow phones and networks

### Legal, trust, and accessibility pending

- [ ] Privacy policy
- [ ] Terms of service
- [ ] Cookie banner/consent if cookies or trackers are used
- [ ] Marketing-email unsubscribe if marketing email exists
- [ ] Data-retention limits
- [ ] Full color-contrast audit
- [ ] Alt text / accessible names for all meaningful media and controls
- [ ] Complete keyboard navigation
- [ ] Verify image, font, code, and open-source licenses
- [ ] Data access and deletion requests
- [ ] Remove dark patterns and unsupported claims
- [ ] Label AI-generated content if AI features are added
- [ ] Terms/privacy acceptance checkbox and recorded acceptance if accounts are added
- [ ] Refund/subscription policies if payments are added
- [ ] Stop collecting unnecessary data
- [ ] Parental-consent flow if children's data is ever collected
- [ ] Separate marketing consent
- [ ] DMCA process
- [ ] Prevent unauthorized AI training on user data
- [ ] Audit third-party SDKs, analytics, and trackers
- [ ] Data-processing agreements and sub-processor list if vendors process user data
- [ ] Business contact details
- [ ] Realistic uptime commitments

### Security pending

- [ ] Proper authentication and authorization
- [ ] Hide API keys and secrets; use environment variables correctly
- [ ] Secure database after persistence is added
- [ ] Enforce HTTPS in production
- [ ] Hash passwords if password accounts are added
- [ ] Server-side validation for all forms and socket events
- [ ] Complete XSS review
- [ ] Logging and monitoring for suspicious activity
- [ ] Lock down admin routes if admin features are added
- [ ] Parameterized queries after a database is added
- [ ] Rate limiting
- [ ] Restrict CORS instead of allowing every origin in production
- [ ] Security headers
- [ ] Secure session cookies if sessions are added
- [ ] CSRF protection where cookie-based state-changing requests exist
- [ ] Expiring password-reset links if accounts are added
- [ ] Restrict upload file types and sizes
- [ ] Verify prices/payments server-side if payments are added
- [ ] Disable production debug mode
- [ ] Update vulnerable dependencies
- [ ] Remove unused packages
- [ ] Check for exposed files
- [ ] Scan Git history for leaked secrets if/when this becomes a Git repository
- [ ] Run a thorough security review and test the protections

## 9. Known limitations right now

- Rooms disappear when the server restarts because state is only in memory.
- Uploaded files remain on disk, but their room metadata is lost after a restart.
- There is no user account system; anyone with a room ID/link can join.
- Uploads are capped at 500 MB and restricted to video MIME types/extensions, though there is no server-side transcoding yet.
- Large videos are served as ordinary files, not adaptive streams.
- Automatic alignment currently uses the first strong onset; repeated beats can cause false alignment.
- Browser audio decoding may fail for some video/container/codec combinations.
- Removing an angle currently removes it from the local client's view; it does not delete the server file or broadcast a deletion.

## 10. Recommended next order of work

1. Test with large real phone videos (MOV/MP4) to benchmark decoding and seeking performance.
2. Add persistent rooms (SQLite/JSON) and automatic room expiry/cleanup.
3. Add upload progress, drag-and-drop, and enhanced mobile touch gestures.
4. Improve alignment with multiple onsets/cross-correlation and confidence handling.
5. Add production security, privacy/legal pages, monitoring, and deployment hardening.
6. Continue through the remaining 100-idea backlog in batches.

## 11. How to run locally

```powershell
cd angleroom
npm install
npm --prefix client install
npm run build
node server.js
```

Then open:

```text
http://localhost:3000/
```

If port `3000` is already in use, stop the previous AngleRoom server process first or start with another port:

```powershell
$env:PORT=3001; node server.js
```
