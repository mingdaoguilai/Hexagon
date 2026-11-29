import { chooseComputerTurn } from './computer.js';

self.onmessage = ({ data: { view, owner } }) => {
  self.postMessage(chooseComputerTurn(view, owner));
};
