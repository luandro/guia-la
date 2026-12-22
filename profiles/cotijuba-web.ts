import cotijuba from "../destinations/cotijuba/destination.js";
import { defineProfile } from "../packages/widget-sdk/src/index.js";

export default defineProfile({ id: "cotijuba-web", destinations: [cotijuba] });
