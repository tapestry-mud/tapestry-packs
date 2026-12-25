// Cross-pack entry: a bare `import { ... } from "@tapestry/core"` resolves here.
//
// What a world pack can reuse from core's item reports. identifyFor is the Identify
// effect itself: call it from a world's own spell, consumable or quest script and the
// player reads the same report core's spell and scroll print.
export {
    identifyFor,
    identifyLines,
    identifiedLines,
    compareLines,
    itemStatLines,
    sendFramed
} from "./items/report.js";
