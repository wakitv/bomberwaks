import '@fontsource/dela-gothic-one/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './style.css';
import { Accounts } from './accounts';
import { App } from './App';
import { h } from './ui/dom';

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const root = document.querySelector<HTMLElement>('#ui')!;

/** Name tags are painted with this font, so it has to be there first. A slow font must not block the game. */
const fonts = Promise.race([
  Promise.all([document.fonts.load('700 50px "Barlow Semi Condensed"'), document.fonts.load('400 50px "Dela Gothic One"')]),
  new Promise((done) => setTimeout(done, 2500)),
]);

try {
  const [accounts] = await Promise.all([Accounts.open(), fonts]);
  const app = new App(canvas, root, accounts);
  root.querySelector('.boot')?.remove();
  app.start();
} catch (error) {
  console.error(error);
  const hasWebGL = document.createElement('canvas').getContext('webgl2') !== null;
  root.replaceChildren(
    h('p', { class: 'boot' }, hasWebGL ? 'The game could not start. Please reload the page.' : 'Your browser cannot show 3D graphics (WebGL 2). Turn on hardware acceleration, or try another browser.'),
  );
}
