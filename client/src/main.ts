import { App } from "./app";
import { MISSIONS } from "./campaign/missions";

const app = new App(document.getElementById("world")!, document.getElementById("interface")!, MISSIONS);
// `?play` opens the demonstration castle directly, for links and measurements.
if (new URLSearchParams(location.search).has("play")) await app.showcase();
else app.menu();
