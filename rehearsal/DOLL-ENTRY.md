# Optional doll-entry rehearsal

Create a room with **開啟公仔彩排房** on the development branch. The QR marks that room as a doll-entry room. The standard **主持人開房** still uses name entry.

The 16 nicknames and Japanese chibi sticker illustrations are synthetic stand-ins. Confirming a doll claims it in the room transaction; concurrent claims allow only one participant. The same tab can refresh or retry without taking a second seat. The host can release a mistaken selection before the player submits gift details; the old session is invalidated and can choose another doll. It is intentionally not possible to remove a player or discard gift details through this control. Displayed nicknames help players recognize their doll; they are not proof of identity.

The selected player's own doll accompanies only that player through registration, lobby, guessing and every reveal. Each hint depends only on the current visible stage and never on undisclosed price, guesses or winners.

Real portraits and nicknames are not bundled or exposed. For design handoff, export one square transparent PNG per figure with a little breathing room around the silhouette and provide the corresponding displayed nickname. Store the real room roster privately; confirm consent and storage before activating a real-player roster.

Verification: \`npm ci --prefix rehearsal\`, then \`python rehearsal/doll_entry_test.py\`, including mobile flow, concurrent claim, rejoin and four-reveal companion. This is not a public deployment or physical-device verification.
