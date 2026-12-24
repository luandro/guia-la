import serra from "../destinations/serra/destination.js";
import { defineProfile } from "../packages/widget-sdk/src/index.js";

export default defineProfile({ id: "serra-web", destinations: [serra] });
