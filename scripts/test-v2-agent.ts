import { BaseSecurityAgent } from "../src/cisoai/agents/base.js";
import type { AgentContext } from "../src/cisoai/agents/context.js";
import type { Message } from "../src/cisoai/core/types.js";

// Mock Tool.execute if we want to avoid real execution, 
// BUT the goal is to wire to REAL logic.
// However, for this test script to run safely without Docker setup in the prompt flow,
// we might want to ensure we target a safe tool or just see if it fails at the right place (Logic layer).

// Let's create a TestAgent
class TestAgent extends BaseSecurityAgent {
    constructor() {
        super({
            name: "TestAgent",
            systemPromptFile: "test.md",
            allowedSkillCategories: ["test"],
            maxIterations: 1,
            thinkingBudget: 0,
            canCreateFindings: false
        });
    }

    protected getDefaultSystemPrompt(): string {
        return "You are a test agent. Run the 'terminal' tool with command 'echo hello'.";
    }

    protected buildInitialMessages(_ctx: AgentContext): Message[] {
        return [{ role: "user", content: "Run terminal echo hello" }];
    }

    protected async shouldContinue(_ctx: AgentContext, _messages: Message[]): Promise<boolean> {
        return false;
    }

    // Expose for testing
    public async testToolExecution() {
        console.log("Testing Tool Execution Wiring...");
        try {
            // We directly call the protected method (via this public wrapper) 
            // to verify the wiring without needing the full LLM loop if possible,
            // OR we can trust the implementation. 
            // Actually, let's try to call it.
            const result = await (this as any).executeTool("terminal", {
                command: "echo hello",
                target: "localhost"
            });
            console.log("✅ Tool Execution Success:", result);
            return true;
        } catch (error) {
            console.error("❌ Tool Execution Failed (Expected if docker not running, but wiring key):", error);
            return false;
        }
    }
}

async function main() {
    console.log("Initializing Test...");

    // Tool registration is handled internally or via specific tools

    const agent = new TestAgent();

    // Test direct wiring
    await agent.testToolExecution();
}

main().catch(console.error);
