/**
 * CISOai Core Engine
 * 
 * AI-First Security Operations Platform
 * Features:
 * - Up to 8 skills per assessment task
 * - Prompt caching for 90% cost reduction
 * - Agent-in-the-loop execution
 */

import { Server } from "./server";
import { Config } from "./config/config";
import { Storage } from "./storage/storage";
import { Bus } from "./bus/bus";
import { Session } from "./session/session";
import { Agent } from "./agent/agent";
import { Tool } from "./tool/tool";
import { Permission } from "./tool/permission";
import { Skill } from "./skill/loader";
import { Skills } from "./skills/skills";
import { Planner, Executor } from "./skills/planner";
import { Provider } from "./provider/provider";

// Re-export all modules
export { Server, Config, Storage, Bus, Session, Agent, Tool, Permission, Skill };
export { Skills, Planner, Executor, Provider };

// Export types
export type { ServerConfig } from "./server";
export type { ConfigSchema, AgentConfig, ToolConfig } from "./config/schema";
export type { SessionData, MessageData } from "./session/session";
export type { AgentDefinition, AgentMode } from "./agent/agent";
export type { ToolDefinition, ToolInput, ToolOutput } from "./tool/tool";
export type { PermissionMode, PermissionRequest } from "./tool/permission";
export type { SkillDefinition } from "./skill/loader";
export type { 
  Skill as SkillType, 
  SkillCategory, 
  SkillSelection, 
  AssessmentContext, 
  AssessmentType 
} from "./skills/skills";
export type { 
  ExecutionPlan, 
  AssessmentObjective, 
  PlanPhase, 
  PlanTask, 
  TaskResult, 
  Finding,
  ExecutionEvent 
} from "./skills/planner";
export type { 
  ModelConfig, 
  ModelTier, 
  ProviderRequest, 
  ProviderResponse 
} from "./provider/provider";

// Version info
export const VERSION = "0.1.0";
export const NAME = "cisoai";

/**
 * Initialize and start CISOai
 */
export async function start(options?: {
  configPath?: string;
  port?: number;
  host?: string;
}) {
  // Load configuration
  const config = await Config.load(options?.configPath);
  
  // Initialize storage
  await Storage.init(config);
  
  // Initialize event bus
  Bus.init();
  
  // Load skills
  await Skill.loadAll(config.skills);
  
  // Load agents
  await Agent.loadAll(config);
  
  // Register tools
  await Tool.registerAll(config);
  
  // Start HTTP server
  const server = await Server.start({
    port: options?.port ?? config.server?.port ?? 3847,
    host: options?.host ?? config.server?.host ?? "127.0.0.1",
  });
  
  console.log(`🛡️  CISOai v${VERSION} started`);
  console.log(`   Server: http://${server.host}:${server.port}`);
  console.log(`   Press Ctrl+C to stop`);
  
  return server;
}

// CLI entry point
if (import.meta.main) {
  const args = process.argv.slice(2);
  
  if (args.includes("--version") || args.includes("-v")) {
    console.log(`cisoai v${VERSION}`);
    process.exit(0);
  }
  
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`
CISOai - AI-First Security Operations Platform

Usage: cisoai [options] [command]

Commands:
  start       Start the CISOai server
  session     Manage sessions
  agent       Run an agent directly
  tool        Execute a tool

Options:
  -v, --version    Show version
  -h, --help       Show this help
  -c, --config     Path to config file
  -p, --port       Server port (default: 3847)
  --host           Server host (default: 127.0.0.1)

Examples:
  cisoai start
  cisoai agent vapt "Scan 192.168.1.0/24 for vulnerabilities"
  cisoai tool nmap --target 192.168.1.1

Documentation: https://cisoai.io/docs
    `);
    process.exit(0);
  }
  
  // Default: start server
  start().catch((err) => {
    console.error("Failed to start CISOai:", err);
    process.exit(1);
  });
}
