/**
 * @file invalid-json.test.ts
 * Tests JSON parsing resilience, markdown code fence extraction,
 * and handling of malformed LLM responses.
 */

import { MockAIProvider } from '../../src/providers/MockAIProvider.ts';
import { ActionValidator } from '../../src/actions/ActionValidator.ts';

class TestableAIProvider extends MockAIProvider {
  public testExtractJson<T>(raw: string): T {
    return this.extractJson<T>(raw);
  }
}

export async function runInvalidJsonTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const provider = new TestableAIProvider();

  // Test 1: Extracts JSON wrapped in markdown code blocks
  try {
    const rawMarkdown = `Here is your requested plan:
\`\`\`json
{
  "planId": "plan_markdown_test",
  "taskGoal": "Test JSON parser",
  "mode": "fast",
  "estimatedSteps": 1,
  "actions": [
    {
      "id": "act_1",
      "type": "press_nav_button",
      "params": { "button": "home" },
      "description": "Press Home"
    }
  ]
}
\`\`\`
Hope this helps!`;

    const parsed = provider.testExtractJson<{ planId: string }>(rawMarkdown);
    if (parsed.planId !== 'plan_markdown_test') {
      throw new Error(`Expected planId 'plan_markdown_test', got '${parsed.planId}'`);
    }
    results.push({ name: 'jsonParser: Extracts JSON from markdown code fence', passed: true });
  } catch (err: any) {
    results.push({ name: 'jsonParser: Extracts JSON from markdown code fence', passed: false, error: err.message });
  }

  // Test 2: Reject completely broken / truncated JSON
  try {
    const brokenJson = `{"planId": "plan_broken", "actions": [ { "id": "act_1"`;
    let threw = false;
    try {
      provider.testExtractJson(brokenJson);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('Expected JSON extraction to throw on malformed/truncated string');
    results.push({ name: 'jsonParser: Throws cleanly on malformed or truncated JSON', passed: true });
  } catch (err: any) {
    results.push({ name: 'jsonParser: Throws cleanly on malformed or truncated JSON', passed: false, error: err.message });
  }

  // Test 3: ActionValidator rejects missing mandatory fields in parsed JSON
  try {
    const missingFieldsPlan = {
      // Missing planId and taskGoal
      mode: 'fast',
      actions: [],
    };
    const res = ActionValidator.validatePlan(missingFieldsPlan);
    if (res.valid) throw new Error('Expected validation failure for missing required fields');
    results.push({ name: 'actionValidator: Fails cleanly when JSON lacks required schema keys', passed: true });
  } catch (err: any) {
    results.push({ name: 'actionValidator: Fails cleanly when JSON lacks required schema keys', passed: false, error: err.message });
  }

  return results;
}
