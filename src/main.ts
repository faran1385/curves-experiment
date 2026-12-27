import "./style.css";
import {createCurvesExperiment} from "./experiment.ts";

await createCurvesExperiment(document.getElementById("viewport") as HTMLCanvasElement);
