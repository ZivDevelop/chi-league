/**
 * The Play-mode controls as a picture: a keyboard cluster and a mouse, each
 * key labelled with what it does. Shown before the first Play match, on the
 * pause menu, and from the bender picker.
 */

import { h } from './dom';

const key = (cap: string, what: string, wide = '') => h(`div.ck${wide}`, null, h('kbd', null, cap), h('span', null, what));

export const controlsCard = (): HTMLElement =>
  h('div.controls-card', null,
    h('div.cc-keys', null,
      h('div.cc-wasd', null,
        h('div.cc-row', null, key('W', 'Forward')),
        h('div.cc-row', null, key('A', 'Left'), key('S', 'Back'), key('D', 'Right'))),
      h('div.cc-list', null,
        key('Q', 'Ultimate'), key('E', 'Utility move'), key('V', 'Avatar State'),
        key('Space', 'Jump', '.wide'), key('Shift', 'Dodge', '.wide'), key('Ctrl', 'Block', '.wide'),
        key('Esc', 'Pause', '.wide'))),
    h('div.cc-mouse', null,
      h('div.cc-mouse-body', null, h('i.l', null, 'L'), h('i.r', null, 'R')),
      h('div.cc-mouse-text', null,
        h('div', null, h('b', null, 'Move the mouse'), ' to aim'),
        h('div', null, h('b', null, 'Left click'), ' quick attack'),
        h('div', null, h('b', null, 'Right click'), ' heavy attack'))));
