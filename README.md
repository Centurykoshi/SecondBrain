# Second Brain

Second Brain is a laptop whiteboard for collecting references, marking up photos and exporting a composition. Guest boards stay in this browser. Optional Better Auth accounts sync boards and images via Neon. The standalone HTML supports guest mode only.

## Workspace

Click the sidebar icon or the three dots beside the page title. Search recent boards by name, create a file, or open **Manage** to import images and transfer editable backups. Click the current board title to rename it. On a narrow screen the sidebar temporarily covers the canvas. On desktop the workspace sits beside the canvas.

The default photo clip is **Wood binder**, with a wood-grain jaw and polished wire handles centered on the top edge. Change **Clip**, **Place** or **Clip size** on a selected image. **Horizontal wood** keeps the long wooden bar available. Existing images retain their own clip. Boards using the old standard centered bar switch to the new preset for future imports only. S, M, L and XL remain available in drawing mode.

## Paper Trail

Open **Sidebar → Paper Trail** to keep thoughts, web links and local image references beside the current board. Use **Capture reference** to add a title, optional personal context and an optional HTTP/HTTPS source (required for link captures). Choose **+** or drag a reference onto the canvas when ready. It becomes a normal existing sticky note/image shape with reference details. Select it and reopen Paper Trail to recover the original source. Removing a captured item does not remove its already placed canvas objects; undo/redo and deletion use the normal editor history.

Trail contents are board-local, included in editable backups and in the existing optional account sync. Images reuse the existing local image processing; identical captures in one board reuse media where stored bytes match, and placing an image does not encode or upload an additional copy. Web addresses are stored as text and open only on an explicit source-link click; no automatic web requests or previews are made. Existing boards/backups without a trail remain valid. A board newly saved with Paper Trail metadata requires a current build; an older standalone version with strict validation cannot interpret the new optional fields.

## Customize shortcuts

Press **?** or open **Sidebar → Keyboard shortcuts**. Search for an action, select its row and press the new key combination. On a touch screen, tap any modifiers and use **Choose key**. Confirm **Reassign** to move a shortcut away from another action. Use **Clear** to remove a binding, the reset icon for one action, or **Reset all** to restore the defaults. Shortcuts are stored in this browser across boards, separately from board backups. Clipboard commands, arrow nudges, finishing text and Escape remain fixed. Your browser or operating system may intercept certain key combinations.

## Open immediately

Run `npm run portable` after installing dependencies to generate Second-Brain.html or download the standalone copy. Keep the HTML file in a stable location and open it in desktop Chromium. The file includes the React interface, styles and editor. It runs without a connection and uses the main-thread image encoder. A browser's file preview may block scripts, downloads or local storage. Open the downloaded file in the browser itself.

Boards belong to the current browser profile and origin. A file URL, localhost and another browser can have different databases. Clearing site data can permanently remove boards. Use **Share → Editable backup** to save a portable copy, then **Sidebar → Manage → Restore backup** to import a new board. The original stays available in the sidebar. The .paperboard file is an unencrypted ZIP containing a manifest, board JSON and every referenced photo, including originals if retained. A backup also includes trashed pages. Share a flattened export if someone should see only the crop.

## Run the Next.js source

Use Node 24 and npm. From the extracted project directory run

```sh
npm ci
npm run dev -- -H 127.0.0.1
```

Open http://127.0.0.1:3000. For the optimized preview, stop development mode and run

```sh
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

The Next.js version uses a worker for supported image imports. It requires the local server to reopen. No secrets, external assets, API keys or service setup are needed. To regenerate the downloadable single-file version, run `npm run portable`.

## First board

1. Paste a screenshot, drag JPEG, PNG or WebP files onto the canvas or choose the image tool. A batch is one undo step. Undo or Delete during processing cancels the pending batch.
2. Press V to select. Shift-click or drag a marquee for multiple objects. Drag a corner to resize, the round handle to rotate, and hold Alt to stretch a photo. Use the four-square button next to the page for grouping, ordering, locks, flips, alignment and distribution. Hold Ctrl or Command during a move to bypass snapping.
3. D draws, P selects pencil, Shift D highlights and E erases. The eraser panel switches between whole objects and stroke splitting. Under More, choose geometry, outlines and frames. Start or end an arrow over an object to bind it.
4. Use T for text or N for a note. Double-click to edit again. Enter adds a line, Ctrl or Command + Enter finishes, and Escape cancels editing. Select the finished item to format it.
5. Use the wheel to zoom, Space-drag to pan, or enable trackpad scrolling in Settings. Shift 1 fits the page, Shift 2 fits selection and 0 resets magnification. The lower-left percentage opens the zoom controls. Press ? for shortcuts.
6. Choose **More → Story Frame** or press S. Drag opposite corners on the board, then reposition or resize the brackets. Choose a preset, texture and clip options. Export PNG, JPEG or WebP. Copy writes a PNG when permitted. JPEG uses white behind transparent areas. Escape returns to selection.
7. Use **Sidebar → Settings → Images** for future photos. Select an existing photo for its own crop, clip, filters, shadow and border. Scroll the panel for all controls. Copy raw photo excludes decoration and adjustments. Enable Keep original before import if the source pixels are needed later.

## Local data and performance

- Standard references target 200,000 bytes and a 1600 px long side. The high-quality option allows 1.25 MB and 3200 px. Small suitable inputs can be reused. Thumbnails and previews have 20 KB and 80 KB ceilings. Quality changes apply to future imports.
- The image limit is 80 MB, 64 megapixels and a 32,000 px maximum edge. Exports are limited to 32 megapixels. Custom edges can be 1–8192 px. Restore accepts this app's uncompressed archive format, up to 320 MiB, with up to 64 MB of board JSON. Do not recompress the ZIP.
- IndexedDB transactions write changed shape records and page membership together. Undo retains up to 80 in-session snapshots. A competing board revision triggers a warning. Keep one editing tab open per board and export a backup before resolving a conflict. Storage denial leaves an unsaved session.
- The 128 MiB budget covers cached decoded bitmaps. It excludes working canvases, encoder scratch memory, export, history and browser overhead. The overview uses smaller images, reduced detail and a reusable canvas with a 96 px margin. Initial loading and large zoom changes cost more than cached pans.

## Verification

```sh
npm ci
npx playwright install chromium
npm run build
npm run typecheck
npm run lint
npm test
npm run e2e
npm run benchmark
```

The benchmark script uses a POSIX shell. On Windows PowerShell set `$env:BENCH='1'` and run `npx playwright test bench`. To use an installed Chromium binary set CHROMIUM_PATH. Tests start a production server on loopback port 3100. They use disposable profiles and write captures and measurements under evidence. The profile query parameter exposes the editor instance to local tests.

## Project guide

- src/app contains the Next.js App Router shell. src/components holds React controls and CSS Modules.
- src/editor contains the document model, history, camera, geometry, spatial index, pointer and keyboard handling and Canvas 2D rendering.
- src/features contains photo attachments, media preparation, bitmap caching and export. src/workers runs the encoder away from the UI where supported.
- src/storage contains browser repositories, IndexedDB upgrades and archive validation. tests covers geometry, ink, history, archive recovery, UI and performance.

## Visual references and sample media

The layout reference is the light editor from the [May 2024 tldraw release](https://tldraw.dev/blog/release-notes-20240502). The screenshot's illustration is not part of the app. The live editor was checked for interaction context. Second Brain uses its own Canvas 2D implementation with Lucide icons.

The test photograph is the scikit-learn flower.jpg example, credited in its distributed metadata to danielbuechele, [Flickr source](https://www.flickr.com/photos/vultilion/6056698931/sizes/z/in/photostream/), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Cropped and annotated versions appear in the screenshots and sample export. The test fixture is separate from the blank app. See tests/fixtures/ATTRIBUTION.txt.

## Optional sync

Apply db/schema.sql once to an empty PostgreSQL database. Set server-only DATABASE_URL, BETTER_AUTH_SECRET and BETTER_AUTH_URL (exact origin without trailing slash). Use a restricted role with read/write access on these tables. Without these settings the app runs locally in guest mode.

For private Cloudflare R2 media, set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY together and redeploy. Use bucket-scoped object read/write credentials. Existing Neon media stays readable. Without R2, uploaded media is limited to 100 MiB per account in Neon. Compressed board metadata has a 4 MB sync limit. Sync is revision-based, not live collaboration. Open the account panel to refresh.

**Quick Paper Trail capture.** Focus the tray and paste with Ctrl/Cmd+V, use its explicit Paste button, or drop images, text and links directly into the tray. Labels are inferred from the content; use Add details or a card's edit button only when helpful. Clipboard image bytes and supported local files become ordinary image references; a browser-dropped URL without image bytes becomes a link (no background fetch). Optional metadata edits are undoable and preserve artwork already placed on the canvas. Normal canvas and text-input paste remain unchanged. At most eight supported images or links per drop, 80 MB per local image, 160 MB total per drop and 4,000 characters per text capture.

**Linked papers (Paper Portals).** In Actions → Link a paper, select another saved paper or page and optionally give the link a label. The canvas card displays a bounded schematic snapshot (no copied artwork or media). Double-click the card, use the Open linked paper action, or press Enter on a selected card by default. A custom or cleared Open linked paper shortcut takes precedence; the return action in the top bar restores the previous view. A deleted, inaccessible, or unavailable destination is reported without opening it. Editable backup and conflict copies re-key links within the same board, while links to other boards still require those boards to exist in the current repository. No additional network service or storage migration is needed. Older deployed builds with strict document validation must be updated before opening documents containing linked-paper fields.

**Storyboard Walk.** Use the existing Story Frame tool to draw a frame, then choose Add to storyboard. The optional storyboard dialog lists ordered named frames, with rename, move and remove controls. Start Walk shows each real canvas region in a clean, read-only view; Previous/Next or arrow keys move through available frames, Escape or Exit restores the original editing view. Wheel zoom is disabled during the walk; window resizing fits the current frame. Temporary preview cameras are never written over the saved editing cameras on any page, including reload during playback. Frame export reuses the existing exporter with the currently chosen output format and dimensions. Saved frame definitions travel in the same editable backup/optional account sync as the board; old documents without these fields remain valid. Frames pointing to deleted pages remain listed but are skipped during playback.
