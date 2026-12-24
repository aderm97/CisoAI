/**
 * Workspace Orchestrator
 *
 * Manages isolated Docker containers for each organization with:
 * - Security tools pre-installed
 * - Persistent volumes for assessment data
 * - Auto-start/stop on demand
 * - Resource limits
 */

import Docker from "dockerode";
import { prisma } from "./db.js";

const docker = new Docker();

export interface ExecResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

export class WorkspaceOrchestrator {
    private static readonly IMAGE = "cisoai-workspace:latest";
    private static readonly NETWORK = "cisoai-network";

    /**
     * Ensure workspace container exists and is running for the organization
     */
    static async ensureWorkspace(orgId: string): Promise<Docker.Container> {
        const containerName = `workspace-${orgId}`;
        const volumeName = `cisoai-${orgId}-data`;

        try {
            // Check if container already exists
            const container = docker.getContainer(containerName);
            const info = await container.inspect();

            // Update workspace record
            await prisma.workspace.upsert({
                where: { organizationId: orgId },
                update: {
                    status: info.State.Running ? "running" : "stopped",
                    containerId: info.Id,
                    lastActiveAt: new Date()
                },
                create: {
                    containerName,
                    volumeName,
                    containerId: info.Id,
                    status: info.State.Running ? "running" : "stopped",
                    organizationId: orgId
                }
            });

            // Start if not running
            if (!info.State.Running) {
                console.log(`🚀 Starting existing workspace: ${containerName}`);
                await container.start();
                await prisma.workspace.update({
                    where: { organizationId: orgId },
                    data: { status: "running", lastActiveAt: new Date() }
                });
            }

            return container;
        } catch (err: any) {
            if (err.statusCode === 404) {
                // Container doesn't exist, create it
                console.log(`📦 Creating new workspace container: ${containerName}`);
                return await this.createWorkspace(orgId, containerName, volumeName);
            }
            throw err;
        }
    }

    /**
     * Create a new workspace container
     */
    private static async createWorkspace(
        orgId: string,
        containerName: string,
        volumeName: string
    ): Promise<Docker.Container> {
        // Ensure volume exists
        try {
            await docker.getVolume(volumeName).inspect();
        } catch (err) {
            console.log(`📁 Creating volume: ${volumeName}`);
            await docker.createVolume({ Name: volumeName });
        }

        // Ensure network exists
        try {
            await docker.getNetwork(this.NETWORK).inspect();
        } catch (err) {
            console.log(`🌐 Creating network: ${this.NETWORK}`);
            await docker.createNetwork({ Name: this.NETWORK });
        }

        // Create container
        const container = await docker.createContainer({
            name: containerName,
            Image: this.IMAGE,
            Tty: true,
            AttachStdin: false,
            AttachStdout: true,
            AttachStderr: true,
            OpenStdin: false,
            HostConfig: {
                Binds: [`${volumeName}:/home/operator`],
                Memory: 2 * 1024 * 1024 * 1024, // 2GB
                CpuQuota: 100000, // 1 CPU
                NetworkMode: this.NETWORK,
                AutoRemove: false,
            },
            Env: [
                `ORG_ID=${orgId}`,
                `WORKSPACE_NAME=${containerName}`
            ],
            Cmd: ["tail", "-f", "/dev/null"], // Keep alive
            WorkingDir: "/home/operator"
        });

        // Start container
        await container.start();
        console.log(`✅ Workspace created and started: ${containerName}`);

        // Store in database
        const info = await container.inspect();
        await prisma.workspace.create({
            data: {
                containerName,
                volumeName,
                containerId: info.Id,
                status: "running",
                organizationId: orgId,
                lastActiveAt: new Date()
            }
        });

        return container;
    }

    /**
     * Execute a command in the workspace container
     * SECURITY: Uses array-based execution to prevent shell injection
     */
    static async execCommand(
        orgId: string,
        command: string,
        workingDir: string = "/home/operator"
    ): Promise<AsyncGenerator<string, void, unknown>> {
        const container = await this.ensureWorkspace(orgId);

        // SECURITY: Parse command into program + args array
        const { program, args } = this.parseCommand(command);

        // Create exec instance with array-based Cmd (no shell interpolation)
        const exec = await container.exec({
            Cmd: [program, ...args],
            AttachStdout: true,
            AttachStderr: true,
            WorkingDir: workingDir,
            User: "operator"
        });

        // Start exec and stream output
        const stream = await exec.start({ hijack: true, stdin: false });

        return (async function* () {
            for await (const chunk of stream) {
                yield chunk.toString();
            }
        })();
    }

    /**
     * Parse a command string into program and arguments array
     * SECURITY: Rejects dangerous shell metacharacters
     */
    private static parseCommand(command: string): { program: string; args: string[] } {
        // Block dangerous shell metacharacters that indicate chaining/injection
        const dangerousPatterns = [
            /[;&|`$(){}[\]<>]/,  // Shell metacharacters
            /\n|\r/,             // Newlines
        ];

        for (const pattern of dangerousPatterns) {
            if (pattern.test(command)) {
                throw new Error("Command contains blocked shell metacharacters");
            }
        }

        // Simple shell-like parsing (handles quoted strings)
        const tokens: string[] = [];
        let current = "";
        let inQuote: string | null = null;

        for (const char of command) {
            if (inQuote) {
                if (char === inQuote) {
                    inQuote = null;
                } else {
                    current += char;
                }
            } else if (char === '"' || char === "'") {
                inQuote = char;
            } else if (char === " " || char === "\t") {
                if (current) {
                    tokens.push(current);
                    current = "";
                }
            } else {
                current += char;
            }
        }

        if (current) {
            tokens.push(current);
        }

        if (tokens.length === 0) {
            throw new Error("Empty command");
        }

        return {
            program: tokens[0],
            args: tokens.slice(1)
        };
    }


    /**
     * Execute command and wait for completion
     * SECURITY: Uses array-based execution to prevent shell injection
     */
    static async execCommandSync(
        orgId: string,
        command: string,
        workingDir: string = "/home/operator"
    ): Promise<ExecResult> {
        const container = await this.ensureWorkspace(orgId);

        // SECURITY: Parse command into program + args array
        const { program, args } = this.parseCommand(command);

        const exec = await container.exec({
            Cmd: [program, ...args],
            AttachStdout: true,
            AttachStderr: true,
            WorkingDir: workingDir,
            User: "operator"
        });

        const stream = await exec.start({ hijack: true, stdin: false });

        let stdout = "";
        let stderr = "";

        for await (const chunk of stream) {
            const output = chunk.toString();
            // Docker multiplex format: first byte is stream type (1=stdout, 2=stderr)
            if (chunk[0] === 1) {
                stdout += output.slice(8); // Skip header
            } else if (chunk[0] === 2) {
                stderr += output.slice(8);
            } else {
                stdout += output;
            }
        }

        const info = await exec.inspect();

        return {
            stdout: stdout.trim(),
            stderr: stderr.trim(),
            exitCode: info.ExitCode || 0
        };
    }

    /**
     * Stop workspace container (but don't remove)
     */
    static async stopWorkspace(orgId: string): Promise<void> {
        try {
            const workspace = await prisma.workspace.findUnique({
                where: { organizationId: orgId }
            });

            if (!workspace) {
                console.log(`⚠️  No workspace found for org: ${orgId}`);
                return;
            }

            const container = docker.getContainer(workspace.containerName);
            await container.stop({ t: 10 });

            await prisma.workspace.update({
                where: { organizationId: orgId },
                data: { status: "stopped" }
            });

            console.log(`⏹️  Stopped workspace: ${workspace.containerName}`);
        } catch (err: any) {
            if (err.statusCode !== 404 && err.statusCode !== 304) {
                throw err;
            }
        }
    }

    /**
     * Remove workspace container and volume (permanent deletion)
     */
    static async removeWorkspace(orgId: string): Promise<void> {
        try {
            const workspace = await prisma.workspace.findUnique({
                where: { organizationId: orgId }
            });

            if (!workspace) {
                console.log(`⚠️  No workspace found for org: ${orgId}`);
                return;
            }

            // Stop and remove container
            const container = docker.getContainer(workspace.containerName);
            try {
                await container.stop({ t: 10 });
            } catch { }
            await container.remove({ force: true });

            // Remove volume
            const volume = docker.getVolume(workspace.volumeName);
            await volume.remove();

            // Remove from database
            await prisma.workspace.delete({
                where: { organizationId: orgId }
            });

            console.log(`🗑️  Removed workspace: ${workspace.containerName}`);
        } catch (err: any) {
            if (err.statusCode !== 404) {
                throw err;
            }
        }
    }

    /**
     * List all files in workspace directory
     */
    static async listFiles(orgId: string, path: string = "."): Promise<string[]> {
        const result = await this.execCommandSync(orgId, `ls -1 ${path}`);
        return result.stdout.split("\n").filter(Boolean);
    }

    /**
     * Read file content from workspace
     */
    static async readFile(orgId: string, filePath: string): Promise<string> {
        const result = await this.execCommandSync(orgId, `cat ${filePath}`);
        if (result.exitCode !== 0) {
            throw new Error(`Failed to read file: ${result.stderr}`);
        }
        return result.stdout;
    }

    /**
     * Write file to workspace
     */
    static async writeFile(orgId: string, filePath: string, content: string): Promise<void> {
        const escapedContent = content.replace(/'/g, "'\\''");
        const result = await this.execCommandSync(
            orgId,
            `echo '${escapedContent}' > ${filePath}`
        );
        if (result.exitCode !== 0) {
            throw new Error(`Failed to write file: ${result.stderr}`);
        }
    }

    /**
     * Get workspace status
     */
    static async getStatus(orgId: string): Promise<{
        status: string;
        containerId: string | null;
        lastActive: Date;
    }> {
        const workspace = await prisma.workspace.findUnique({
            where: { organizationId: orgId }
        });

        if (!workspace) {
            return { status: "not_created", containerId: null, lastActive: new Date() };
        }

        try {
            const container = docker.getContainer(workspace.containerName);
            const info = await container.inspect();
            return {
                status: info.State.Running ? "running" : "stopped",
                containerId: info.Id,
                lastActive: workspace.lastActiveAt
            };
        } catch (err) {
            return {
                status: "error",
                containerId: workspace.containerId,
                lastActive: workspace.lastActiveAt
            };
        }
    }
}




