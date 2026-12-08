import test from "node:test";
import assert from "node:assert/strict";
import {priceVerdict} from "../supabase/functions/plate-game/engine.mjs";

test("Only paying more than the guesses makes the giver Plate King",()=>{
  assert.deepEqual(priceVerdict(500,[500,480,520,300]),{average:450,king:true});
  assert.deepEqual(priceVerdict(500,[500,480,520]),{average:500,king:false});
  assert.deepEqual(priceVerdict(500,[500,480,520,700]),{average:550,king:false});
});
test("Verdict uses the unrounded mean and ignores the absence of submissions",()=>{
  assert.deepEqual(priceVerdict(500,[499,500,500]),{average:1499/3,king:true});
  assert.deepEqual(priceVerdict(500,[500,500,501]),{average:1501/3,king:false});
  assert.deepEqual(priceVerdict(500,[]),{average:null,king:false});
});
