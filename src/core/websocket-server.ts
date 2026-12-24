import { WebSocketServer, WebSocket } from "ws";
import { IncomingMessage } from "http";
import { ShellHandler } from "./shell.js";
import { safeSubscribe } from "./db.js";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger.js";
import { verifySessionToken } from "../api/middleware/auth.js";

interface WebSocketClient {
    id: string;
    ws: WebSocket;
    type: "shell" | "dashboard";
    assessmentId?: string;
    organizationId?: string;
    userId?: string;
}

export class MedusaXWebSocketServer {
    private wss: WebSocketServer;
    private clients: Map<string, WebSocketClient> = new Map();

    constructor(server: any) {
        this.wss = new WebSocketServer({ noServer: true });

        // Handle WebSocket upgrades
        server.on("upgrade", async (request: IncomingMessage, socket: any, head: Buffer) => {
            const url = new URL(request.url!, `http://${request.headers.host}`);

            if (url.pathname.startsWith("/ws/")) {
                // 1. Authenticate the connection
                try {
                    const cookieHeader = request.headers.cookie || "";
                    const cookies = cookieHeader.split(';').reduce((acc: any, cookie) => {
                        const [k, v] = cookie.trim().split('=');
                        if (k && v) acc[k] = v;
                        return acc;
                    }, {});

                    const token = cookies["authjs.session-token"] || cookies["__Secure-authjs.session-token"];

                    if (!token) {
                        logger.warn({ ip: request.socket.remoteAddress }, "🛑 WS Connection Blocked: No Session Token");
                        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
                        socket.destroy();
                        return;
                    }

                    const user = await verifySessionToken(token);
                    (request as any).user = user; // Attach user to request for connection handler

                    this.wss.handleUpgrade(request, socket, head, (ws) => {
                        this.wss.emit("connection", ws, request);
                    });

                } catch (err) {
                    logger.error({ err, ip: request.socket.remoteAddress }, "🛑 WS Auth Verification Failed");
                    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
                    socket.destroy();
                }
            } else {
                socket.destroy();
            }
        });

        // Handle connections
        this.wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
            this.handleConnection(ws, request);
        });

        logger.info("🔌 WebSocket server initialized");
    }

    private handleConnection(ws: WebSocket, request: IncomingMessage) {
        const url = new URL(request.url!, `http://${request.headers.host}`);
        const pathname = url.pathname;
        const user = (request as any).user;

        // Route based on path
        if (pathname.startsWith("/ws/shell/")) {
            const assessmentId = pathname.split("/ws/shell/")[1];
            this.handleShellConnection(ws, assessmentId, user);
        } else if (pathname.startsWith("/ws/dashboard/")) {
            const orgId = pathname.split("/ws/dashboard/")[1];
            this.handleDashboardConnection(ws, orgId, user);
        } else {
            ws.close(4004, "Invalid WebSocket path");
        }
    }

    /**
     * Handle AI Shell connection
     */
    private async handleShellConnection(
        ws: WebSocket,
        assessmentId: string,
        user: any
    ) {
        const clientId = randomUUID();
        const userId = user.id;

        logger.info({ assessmentId, userId }, `🔗 Shell connection established`);

        try {
            // Load shell context
            const context = await ShellHandler.loadContext(assessmentId, userId);
            const shellHandler = new ShellHandler(context);

            // Register client
            const client: WebSocketClient = {
                id: clientId,
                ws,
                type: "shell",
                assessmentId,
                organizationId: context.organizationId,
                userId
            };
            this.clients.set(clientId, client);

            // Send connection acknowledgment
            ws.send(JSON.stringify({
                type: "connected",
                message: "AI Shell connected",
                assessmentId,
                timestamp: new Date().toISOString()
            }));

            // Handle messages
            ws.on("message", async (data: Buffer) => {
                try {
                    const message = JSON.parse(data.toString());

                    if (message.type === "input") {
                        // Process user input through AI
                        for await (const shellMsg of shellHandler.processInput(message.content)) {
                            if (ws.readyState === WebSocket.OPEN) {
                                ws.send(JSON.stringify(shellMsg));
                            }
                        }
                    } else if (message.type === "ping") {
                        ws.send(JSON.stringify({ type: "pong", timestamp: new Date().toISOString() }));
                    }
                } catch (err) {
                    logger.error({ err }, "[WS] Shell message error");
                    ws.send(JSON.stringify({
                        type: "error",
                        content: "Failed to process message",
                        timestamp: new Date().toISOString()
                    }));
                }
            });

            ws.on("close", () => {
                logger.info({ assessmentId, clientId }, "Shell disconnected");
                this.clients.delete(clientId);
            });

            ws.on("error", (err) => {
                logger.error({ err }, "[WS] Shell error");
                this.clients.delete(clientId);
            });

        } catch (err: any) {
            logger.error({ err }, "[WS] Shell connection error");
            ws.close(4003, `Failed to initialize shell: ${err.message}`);
        }
    }

    /**
     * Handle Dashboard connection
     */
    private async handleDashboardConnection(
        ws: WebSocket,
        orgId: string,
        _user: any
    ) {
        const clientId = randomUUID();

        console.log(`📊 Dashboard connection: ${orgId} (client: ${clientId})`);

        try {
            // Register client
            const client: WebSocketClient = {
                id: clientId,
                ws,
                type: "dashboard",
                organizationId: orgId
            };
            this.clients.set(clientId, client);

            // Send connection acknowledgment
            ws.send(JSON.stringify({
                type: "connected",
                message: "Dashboard connected",
                organizationId: orgId,
                timestamp: new Date().toISOString()
            }));

            // Subscribe to organization events
            const unsubscribe = safeSubscribe(`dashboard:${orgId}`, (message) => {
                if (ws.readyState === WebSocket.OPEN) {
                    try {
                        const event = JSON.parse(message);
                        ws.send(JSON.stringify(event));
                    } catch (err) {
                        logger.error({ err }, "[WS] Dashboard event parse error");
                    }
                }
            });

            // Also subscribe to global security feed
            const unsubscribeFeed = safeSubscribe("security-feed", (message) => {
                if (ws.readyState === WebSocket.OPEN) {
                    try {
                        const feedItem = JSON.parse(message);
                        ws.send(JSON.stringify({
                            type: "feed:item",
                            data: feedItem,
                            timestamp: new Date().toISOString()
                        }));
                    } catch (err) {
                        logger.error({ err }, "[WS] Feed event parse error");
                    }
                }
            });

            ws.on("message", (data: Buffer) => {
                try {
                    const message = JSON.parse(data.toString());
                    if (message.type === "ping") {
                        ws.send(JSON.stringify({ type: "pong", timestamp: new Date().toISOString() }));
                    }
                } catch (err) {
                    logger.error({ err }, "[WS] Dashboard message error");
                }
            });

            ws.on("close", () => {
                logger.info({ orgId, clientId }, "Dashboard disconnected");
                unsubscribe();
                unsubscribeFeed();
                this.clients.delete(clientId);
            });

            ws.on("error", (err) => {
                logger.error({ err }, "[WS] Dashboard error");
                unsubscribe();
                unsubscribeFeed();
                this.clients.delete(clientId);
            });

        } catch (err: any) {
            logger.error({ err }, "[WS] Dashboard connection error");
            ws.close(4003, `Failed to initialize dashboard: ${err.message}`);
        }
    }

    /**
     * Broadcast to all dashboard clients for an organization
     */
    broadcastToDashboard(orgId: string, event: any) {
        const clients = Array.from(this.clients.values()).filter(
            c => c.type === "dashboard" && c.organizationId === orgId
        );

        const message = JSON.stringify(event);
        for (const client of clients) {
            if (client.ws.readyState === WebSocket.OPEN) {
                client.ws.send(message);
            }
        }
    }

    /**
     * Get connection stats
     */
    getStats() {
        const shellClients = Array.from(this.clients.values()).filter(c => c.type === "shell");
        const dashboardClients = Array.from(this.clients.values()).filter(c => c.type === "dashboard");

        return {
            total: this.clients.size,
            shell: shellClients.length,
            dashboard: dashboardClients.length,
            byOrg: Array.from(this.clients.values()).reduce((acc, client) => {
                if (client.organizationId) {
                    acc[client.organizationId] = (acc[client.organizationId] || 0) + 1;
                }
                return acc;
            }, {} as Record<string, number>)
        };
    }
}




