# Wobble Cricket

A physics cricket game in plain JavaScript and HTML canvas, with no libraries.

**Play:** open `index.html`. Move the mouse (or drag) to swing; click to start.

## How it works
- **Batter:** a ragdoll using Verlet integration, with distance constraints for bones. He leans and crouches with the bat, a loose elbow swings, and a hard hit knocks him back.
- **Bat:** a damped spring follows the mouse angle, so it has weight.
- **Ball:** gravity, air drag and spin. Spin curves the flight (Magnus effect), the seam turns with it, and a rubbing contact with the bat or pitch changes the spin.
- **Bounces:** the ball grips and slides on the ground, so backspin checks and topspin skids on. The pitch is firmer than the outfield, and a rolling ball slows down.
- **Bowler:** runs in, swings his arm over and lets go. Fast, Medium, Slower ball (backspin) and Topspinner each fly differently, and the name shows as he runs in.
- **Stumps and bails:** they fall and tumble when hit, and dust and sparks fly on contact.
- **Fielders:** drift toward a ball in the air.
- **Substeps:** 10 per frame so a fast ball does not pass through the bat.

## Scoring
Over the right edge: 6 on the full, 4 after a bounce. Shorter shots score 1 to 3.
You are out if bowled, or caught by a fielder before the ball bounces.

Inspired by the physics cricket genre, including Bennett Foddy's *Little Master Cricket*.
All code and art here are original.
