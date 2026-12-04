/** Chi League entry: one shared 3D engine behind the management UI. */
import './ui/league.css';
import './ui/theme.css';
import './ui/dock.css';
import './ui/competitive.css';
import { Engine } from '@/game/engine';
import { App } from '@/ui/app';
import { installIconizer } from '@/ui/icons';

const engine = new Engine(document.getElementById('game') as HTMLCanvasElement);
new App(engine);
installIconizer();
// Dev builds only: a handle for poking a live match from the console.
if (import.meta.env.DEV) Object.assign(window, { chiEngine: engine });
// Trailer capture mode: clean-footage hotkeys (see src/dev/trailer.ts).
if (new URLSearchParams(location.search).has('trailer')) void import('./dev/trailer').then((t) => t.installTrailer(engine));
