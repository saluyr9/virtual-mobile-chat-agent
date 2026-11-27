# API Reference — AI Intelligence Engine

Comprehensive reference for all core classes and exported functions.

---

## 1. `CommandInterpreter`
The primary unified facade for interpreting and executing user commands.

```typescript
class CommandInterpreter {
  constructor(
    aiProvider: AIProvider,
    device: DeviceAdapterInterface,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager
  );

  /**
   * Automatically classifies instruction as Fast Mode or Agent Mode, executes it,
   * updates contextual memory, and returns full results.
   */
  executeCommand(
    instruction: string,
    options?: ExecutionOptions & { mode?: 'auto' | 'fast' | 'agent' }
  ): Promise<CommandExecutionResult>;

  /**
   * Inspects instruction string complexity and returns 'fast' | 'agent'.
   */
  classifyMode(instruction: string): 'fast' | 'agent';

  /**
   * Returns previous command history stored in conversational memory.
   */
  getHistory(): Array<TaskHistoryEntry>;

  /** Clears contextual memory */
  clearHistory(): void;
}
```

---

## 2. `AnthropicProvider`
Concrete AI provider integrating with Anthropic Claude models.

```typescript
class AnthropicProvider extends BaseAIProvider {
  constructor(config?: {
    apiKey?: string;          // Defaults to process.env.ANTHROPIC_API_KEY
    defaultModel?: string;    // Defaults to 'claude-3-5-sonnet-20241022'
    maxRetries?: number;      // Defaults to 3 (exponential backoff)
    timeoutMs?: number;       // Defaults to 30,000ms
  });

  completeChat(messages: ChatMessage[], options?: ProviderRequestOptions): Promise<AIProviderResponse>;
  generateStructuredPlan<T>(messages: ChatMessage[], schemaDescription: string, options?: ProviderRequestOptions): Promise<{ data: T; usage: TokenUsage }>;
  isConfigured(): boolean;
  getDefaultModel(): string;
  getCumulativeUsage(): TokenUsage;
}
```

---

## 3. `FastModeEngine`
High-speed engine for executing deterministic or 1-shot commands.

```typescript
class FastModeEngine {
  constructor(
    aiProvider: AIProvider,
    executionEngine: ExecutionEngine,
    resourceManager?: ResourceManager
  );

  /** Matches regex commands to instant plans (0 AI calls) */
  matchDeterministicPlan(instruction: string): ActionPlan | null;

  /** Plans and dispatches fast commands */
  executeFastCommand(instruction: string, options?: ExecutionOptions): Promise<{
    plan: ActionPlan;
    results: ActionResult[];
    completed: boolean;
    stopReason?: string;
  }>;
}
```

---

## 4. `AgentModeEngine`
Autonomous multi-turn ReAct reasoning loop.

```typescript
class AgentModeEngine {
  constructor(
    aiProvider: AIProvider,
    device: DeviceAdapterInterface,
    executionEngine: ExecutionEngine,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager
  );

  /**
   * Executes autonomous task loop: Observe -> Reflect -> Act -> Verify.
   */
  runAutonomousTask(
    instruction: string,
    previousContext?: string,
    options?: ExecutionOptions
  ): Promise<AgentTaskReport>;
}
```

---

## 5. `ExecutionEngine`
Provider-independent action dispatcher.

```typescript
class ExecutionEngine {
  constructor(
    device: DeviceAdapterInterface,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager
  );

  /** Dispatches an ActionPlan sequentially with circuit breaker protection */
  executePlan(plan: ActionPlan, options?: ExecutionOptions): Promise<{
    completed: boolean;
    results: ActionResult[];
    stoppedAtStep?: number;
    stopReason?: string;
  }>;

  /** Dispatches a single action with before/after observation & verification */
  executeAction(action: AnyActionItem, options?: ExecutionOptions): Promise<ActionResult>;
}
```

---

## 6. `VerificationEngine`
Evidence-based honest action verification.

```typescript
class VerificationEngine {
  /**
   * Compares before-and-after observations against expected results.
   * Returns status: 'SUCCESS' | 'FAILURE' | 'UNVERIFIED'.
   */
  static verifyAction(
    action: AnyActionItem,
    before: ScreenState,
    after: ScreenState,
    diff: ScreenChangeDiff
  ): VerificationEvidence;
}
```

---

## 7. `SecurityGuard`
Multi-layer protection against malicious inputs and unsafe operations.

```typescript
class SecurityGuard {
  constructor(customPolicy?: Partial<SecurityPolicy>);

  /** Evaluates action safety: SAFE, SENSITIVE (approval needed), or FORBIDDEN */
  evaluateAction(action: AnyActionItem): SecurityEvaluation;

  /** Sanitizes screen text and defangs indirect prompt injection attempts */
  sanitizeScreenText(rawText: string): PromptInjectionCheckResult;

  /** Wraps screen content in tamper-resistant delimiters for the LLM */
  wrapUntrustedScreenContext(elementsText: string[]): string;

  /** Masks API keys and bearer tokens from strings */
  redactSecrets(input: string): string;
}
```

---

## 8. `ResourceManager`
Resource budgeting and cost tracking.

```typescript
class ResourceManager {
  constructor(customLimits?: Partial<ResourceLimits>);

  startTask(): void;
  recordAiCall(inputTokens: number, outputTokens: number, model?: string): void;
  recordStep(): void;
  checkTimeout(): void;
  getMetrics(): ResourceMetrics;
  getLimits(): ResourceLimits;
  stop(): void;
}
```
