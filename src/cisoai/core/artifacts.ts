/**
 * CisoAI Artifact Store
 * 
 * Manages large state artifacts (scan results, logs, heavy JSON) 
 * by saving them to disk/storage and returning lightweight references
 * to be kept in the Agent State.
 */

import * as fs from "fs/promises";
import * as path from "path";
import { randomUUID } from "crypto";

export interface Artifact {
    id: string;
    type: "file" | "text" | "json";
    path?: string;
    content?: string; // For small content
    metadata: Record<string, unknown>;
    createdAt: Date;
}

const ARTIFACT_DIR = ".artifacts";

export class ArtifactStore {
    private static instance: ArtifactStore;

    // Simple in-memory cache for metadata
    private artifacts = new Map<string, Artifact>();

    private constructor() {
        this.init();
    }

    public static getInstance(): ArtifactStore {
        if (!ArtifactStore.instance) {
            ArtifactStore.instance = new ArtifactStore();
        }
        return ArtifactStore.instance;
    }

    private async init() {
        try {
            await fs.mkdir(ARTIFACT_DIR, { recursive: true });
        } catch (err) {
            console.error("Failed to create artifact dir", err);
        }
    }

    /**
     * Store a large text/json artifact
     */
    public async store(
        content: string | object,
        type: "text" | "json" = "text",
        metadata: Record<string, unknown> = {}
    ): Promise<Artifact> {
        const id = randomUUID();
        const date = new Date().toISOString().split("T")[0];
        const filename = `${date}_${id}.${type === "json" ? "json" : "txt"}`;
        const filePath = path.join(ARTIFACT_DIR, filename);

        const data = typeof content === "object" ? JSON.stringify(content, null, 2) : content;

        await fs.writeFile(filePath, data, "utf-8");

        const artifact: Artifact = {
            id,
            type: "file",
            path: filePath,
            metadata,
            createdAt: new Date()
        };

        this.artifacts.set(id, artifact);
        return artifact;
    }

    /**
     * Retrieve an artifact
     */
    public async retrieve(id: string): Promise<string | null> {
        const artifact = this.artifacts.get(id);
        if (!artifact || !artifact.path) return null;

        try {
            return await fs.readFile(artifact.path, "utf-8");
        } catch (err) {
            console.error(`Failed to read artifact ${id}`, err);
            return null;
        }
    }

    /**
     * Get artifact metadata
     */
    public get(id: string): Artifact | undefined {
        return this.artifacts.get(id);
    }
}

export const artifactStore = ArtifactStore.getInstance();



