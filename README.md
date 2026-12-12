# Revolution II · Meridian

A single-player encounter at Clock Square. Lead Red through a district under pressure, keep the evacuation moving and decide whether your next supply delivery goes to a reserve squad or a failing building.

**[Download Meridian.html](meridian/Meridian.html)** with GitHub’s **Download raw file** button and open the saved file in a modern desktop browser with WebGL 2. A single file contains the entire encounter. No server or sign-in is needed to play.

[Watch a browser playthrough](meridian/Meridian.mp4) · [Development notes and roadmap](meridian/README.md)

![Live street-level view in WebKit](meridian/Street.jpg)

## Play

Choose a squad at the bottom and click A, B or C to begin. **Start** lets the three squads carry out their opening orders. The first side to 120 points wins. At three minutes the higher score wins. Uncontested districts under your control each pay one point per second after contact.

- **Move** by clicking the street. Click a house icon to occupy its ground floor. Send the squad elsewhere to leave. The percentage shows structural integrity.
- **Stabilise** spends 25 supply to restore up to 48 integrity to the most damaged surviving building. A collapse forces the occupants out and changes the routes for everyone.
- **Escort** civilians by keeping a friendly squad near them. Rescue speeds them up most. Each person who gets out earns two supply.
- **Reserve** costs 55 supply. You can have five living squads. Give the new squad an order after it arrives at South Gate.
- **Recover** sends the selected squad back to South Gate to restore strength and morale. A squad whose morale breaks withdraws automatically.
- **Follow** or F takes you to street level. Q and E orbit, scroll zooms, drag pans, M resets the view and Space pauses. You can give orders while paused. Use the on-screen controls if your keyboard shortcuts conflict.

![Command view of the same match](meridian/Square.jpg)

## Development

Use Node 24 and run `npm ci` once. On this branch `npm run dev` launches Meridian. `npm run build` writes `meridian/Meridian.html` and `dist/index.html`. Serve the latter with `npm run preview`. Run `npm run test:meridian` for the simulation checks.

The previous editions remain available in [the branch archive](LEGACY.md). To run First Light on this checkout use `npm run dev:legacy` or `npm run build:legacy`. The original game remains on main.
