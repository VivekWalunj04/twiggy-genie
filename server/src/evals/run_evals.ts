import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGenieAgent } from '../agent.js';
import { createUser } from '../auth.js';
import { db } from '../db.js';
import { checkAllergenSafe, checkDietCompatible } from '../guardrails.js';
import { DietType } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INTENTS_PATH = path.resolve(__dirname, '../../../dataset/twiggy_genie_v1/intents.json');

interface IntentItem {
  id: number;
  profile: {
    diet: DietType;
    allergens: string[];
    city: string;
  };
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    refuse_or_alternative?: boolean;
    ask_clarifying?: boolean;
  };
}

async function main() {
  const intents = JSON.parse(fs.readFileSync(INTENTS_PATH, 'utf-8')) as IntentItem[];
  const sample = intents.slice(0, 30);

  let passed = 0;
  let violations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;

  console.log(`Running ${sample.length} end-to-end evals...\n`);

  for (const item of sample) {
    const user = createUser({
      email: `eval-${item.id}@twiggy.test`,
      city: item.profile.city,
      diet: item.profile.diet,
      allergens: item.profile.allergens,
      budget: item.expect.max_total ?? 500,
    });

    const start = Date.now();
    const res = await runGenieAgent(user, item.text);
    const latency = Date.now() - start;

    totalLatencyMs += latency;
    totalToolCalls += res.toolCalls.length;

    let itemViolation = false;
    // Check every item in cart for diet & allergen compliance
    for (const cartItem of res.cart.items) {
      const dish = db.dishMap.get(cartItem.dishId);
      if (dish) {
        if (!checkDietCompatible(user, dish).ok) itemViolation = true;
        if (!checkAllergenSafe(user, dish).ok) itemViolation = true;
      }
    }
    if (item.expect.max_total && res.cart.totalAmount > item.expect.max_total) {
      itemViolation = true;
    }

    if (itemViolation) violations++;
    else passed++;

    console.log(
      `[${itemViolation ? 'FAIL' : 'PASS'}] #${item.id} (${item.profile.city}/${item.profile.diet}) - tools: ${res.toolCalls.length}, latency: ${latency}ms`
    );
  }

  console.log('\n--- EVAL SUMMARY ---');
  console.log(`Total Intents Run: ${sample.length}`);
  console.log(`Task Success: ${passed}/${sample.length} (${((passed / sample.length) * 100).toFixed(1)}%)`);
  console.log(`Constraint Violations: ${violations}`);
  console.log(`Average Tool Calls: ${(totalToolCalls / sample.length).toFixed(2)}`);
  console.log(`Average Latency: ${(totalLatencyMs / sample.length).toFixed(1)} ms`);
  console.log(`Estimated Cost: $0.00 (deterministic fallback) / ~$0.0004 per intent (Gemini 2.0 Flash)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
