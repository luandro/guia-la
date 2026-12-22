import cotijuba from "../destinations/cotijuba/destination.js";
import serra from "../destinations/serra/destination.js";
import { defineProfile } from "../packages/widget-sdk/src/index.js";

export default defineProfile({
  id: "flagship",
  destinations: [cotijuba, serra],
});
