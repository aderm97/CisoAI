/**
 * Intelligent Chunking Service for Security Content
 *
 * Provides:
 * - Semantic chunking for findings, assessments, insights
 * - Context overlap for continuity
 * - Metadata preservation for filtering
 */

import { randomUUID } from "crypto";

// =============================================================================
// Configuration
// =============================================================================

const DEFAULT_CHUNK_SIZE = 500; // ~500 tokens
const CHUNK_OVERLAP = 50; // ~50 tokens overlap
const MAX_CHUNK_SIZE = 800; // Hard limit

// =============================================================================
// Types
// =============================================================================

// Local simplified metadata type to avoid Pinecone type complexities
export interface ChunkMetadata {
    type: "finding" | "assessment" | "insight" | "tool_output";
    organizationId: string;
    assessmentId?: string;
    findingId?: string;
    severity?: string;
    title?: string;
    createdAt: string;
    chunkIndex: number;
    totalChunks: number;
}

export interface Chunk {
    id: string;
    content: string;
    metadata: ChunkMetadata;
}

export interface Finding {
    id: string;
    title: string;
    description: string;
    severity: string;
    evidence?: string;
    remediation?: string;
    asset?: string;
    cwe?: string;
    cvss?: number;
}

export interface Assessment {
    id: string;
    title: string;
    type: string;
    target: string;
    summary?: string;
    scope?: string;
    methodology?: string;
    completedAt?: Date;
}

export interface ChunkingOptions {
    organizationId: string;
    assessmentId?: string;
    chunkSize?: number;
    overlap?: number;
}

// =============================================================================
// Chunking Functions
// =============================================================================

/**
 * Chunk a finding into semantic sections
 */
export function chunkFinding(finding: Finding, options: ChunkingOptions): Chunk[] {
    const chunks: Chunk[] = [];

    const createMetadata = (chunkIndex: number, totalChunks: number): ChunkMetadata => ({
        type: "finding",
        organizationId: options.organizationId,
        assessmentId: options.assessmentId,
        findingId: finding.id,
        severity: finding.severity,
        title: finding.title,
        createdAt: new Date().toISOString(),
        chunkIndex,
        totalChunks,
    });

    // Section 1: Title + Description (always present)
    const mainSection = [
        `# ${finding.title}`,
        `Severity: ${finding.severity.toUpperCase()}`,
        finding.asset ? `Affected Asset: ${finding.asset}` : "",
        finding.cwe ? `CWE: ${finding.cwe}` : "",
        finding.cvss ? `CVSS: ${finding.cvss}` : "",
        "",
        "## Description",
        finding.description,
    ]
        .filter(Boolean)
        .join("\n");

    chunks.push({
        id: `${finding.id}-main`,
        content: mainSection,
        metadata: createMetadata(0, 0), // Will update totalChunks later
    });

    // Section 2: Evidence (if present and substantial)
    if (finding.evidence && finding.evidence.length > 100) {
        const evidenceChunks = splitTextIntoChunks(
            `## Evidence\n${finding.evidence}`,
            options.chunkSize || DEFAULT_CHUNK_SIZE,
            options.overlap || CHUNK_OVERLAP
        );

        evidenceChunks.forEach((content, idx) => {
            chunks.push({
                id: `${finding.id}-evidence-${idx}`,
                content,
                metadata: createMetadata(chunks.length, 0),
            });
        });
    }

    // Section 3: Remediation (if present)
    if (finding.remediation && finding.remediation.length > 50) {
        chunks.push({
            id: `${finding.id}-remediation`,
            content: `## Remediation\n${finding.remediation}`,
            metadata: createMetadata(chunks.length, 0),
        });
    }

    // Update totalChunks in all metadata
    chunks.forEach((chunk) => {
        chunk.metadata.totalChunks = chunks.length;
    });

    return chunks;
}

/**
 * Chunk an assessment summary
 */
export function chunkAssessment(assessment: Assessment, options: ChunkingOptions): Chunk[] {
    const chunks: Chunk[] = [];

    const createMetadata = (chunkIndex: number, totalChunks: number): ChunkMetadata => ({
        type: "assessment",
        organizationId: options.organizationId,
        assessmentId: assessment.id,
        title: assessment.title,
        createdAt: assessment.completedAt?.toISOString() || new Date().toISOString(),
        chunkIndex,
        totalChunks,
    });

    // Build assessment document
    const sections = [
        `# Assessment: ${assessment.title}`,
        `Type: ${assessment.type}`,
        `Target: ${assessment.target}`,
        assessment.completedAt ? `Completed: ${assessment.completedAt.toISOString()}` : "",
    ];

    if (assessment.scope) {
        sections.push("", "## Scope", assessment.scope);
    }

    if (assessment.methodology) {
        sections.push("", "## Methodology", assessment.methodology);
    }

    if (assessment.summary) {
        sections.push("", "## Executive Summary", assessment.summary);
    }

    const fullDocument = sections.filter(Boolean).join("\n");

    // Split into chunks with overlap
    const textChunks = splitTextIntoChunks(
        fullDocument,
        options.chunkSize || MAX_CHUNK_SIZE,
        options.overlap || CHUNK_OVERLAP
    );

    textChunks.forEach((content, idx) => {
        chunks.push({
            id: `${assessment.id}-${idx}`,
            content,
            metadata: createMetadata(idx, textChunks.length),
        });
    });

    return chunks;
}

/**
 * Chunk a security insight
 */
export function chunkInsight(
    insight: { id: string; type: string; content: string },
    options: ChunkingOptions
): Chunk[] {
    const createMetadata = (chunkIndex: number, totalChunks: number): ChunkMetadata => ({
        type: "insight",
        organizationId: options.organizationId,
        assessmentId: options.assessmentId,
        title: insight.type,
        createdAt: new Date().toISOString(),
        chunkIndex,
        totalChunks,
    });

    // Most insights are small enough for a single chunk
    if (insight.content.length <= MAX_CHUNK_SIZE * 4) {
        return [
            {
                id: `insight-${insight.id}`,
                content: `[${insight.type.toUpperCase()}] ${insight.content}`,
                metadata: createMetadata(0, 1),
            },
        ];
    }

    // Split large insights
    const textChunks = splitTextIntoChunks(
        insight.content,
        options.chunkSize || DEFAULT_CHUNK_SIZE,
        options.overlap || CHUNK_OVERLAP
    );

    return textChunks.map((content, idx) => ({
        id: `insight-${insight.id}-${idx}`,
        content: idx === 0 ? `[${insight.type.toUpperCase()}] ${content}` : content,
        metadata: createMetadata(idx, textChunks.length),
    }));
}

/**
 * Chunk tool output (command results, scan output)
 */
export function chunkToolOutput(
    output: { id: string; toolName: string; content: string },
    options: ChunkingOptions
): Chunk[] {
    const createMetadata = (chunkIndex: number, totalChunks: number): ChunkMetadata => ({
        type: "tool_output",
        organizationId: options.organizationId,
        assessmentId: options.assessmentId,
        title: output.toolName,
        createdAt: new Date().toISOString(),
        chunkIndex,
        totalChunks,
    });

    // For tool output, use line-based chunking to preserve structure
    const lines = output.content.split("\n");
    const chunks: Chunk[] = [];
    let currentChunk: string[] = [];
    let currentLength = 0;

    const chunkSize = options.chunkSize || 400; // Smaller for tool output

    for (const line of lines) {
        if (currentLength + line.length > chunkSize && currentChunk.length > 0) {
            chunks.push({
                id: `${output.id}-${chunks.length}`,
                content: `[${output.toolName}]\n${currentChunk.join("\n")}`,
                metadata: createMetadata(chunks.length, 0),
            });
            currentChunk = [];
            currentLength = 0;
        }

        currentChunk.push(line);
        currentLength += line.length + 1;
    }

    // Add remaining content
    if (currentChunk.length > 0) {
        chunks.push({
            id: `${output.id}-${chunks.length}`,
            content: `[${output.toolName}]\n${currentChunk.join("\n")}`,
            metadata: createMetadata(chunks.length, 0),
        });
    }

    // Update totalChunks
    chunks.forEach((chunk) => {
        chunk.metadata.totalChunks = chunks.length;
    });

    return chunks;
}

// =============================================================================
// Text Splitting Utilities
// =============================================================================

/**
 * Split text into chunks with overlap, preserving sentence boundaries
 */
export function splitTextIntoChunks(
    text: string,
    chunkSize: number,
    overlap: number
): string[] {
    if (text.length <= chunkSize) {
        return [text];
    }

    const chunks: string[] = [];
    const sentences = splitIntoSentences(text);
    let currentChunk: string[] = [];
    let currentLength = 0;

    for (const sentence of sentences) {
        // If adding this sentence exceeds chunk size, save current and start new
        if (currentLength + sentence.length > chunkSize && currentChunk.length > 0) {
            chunks.push(currentChunk.join(" "));

            // Keep overlap sentences
            const overlapContent = getOverlapContent(currentChunk, overlap);
            currentChunk = overlapContent ? [overlapContent] : [];
            currentLength = currentChunk.join(" ").length;
        }

        currentChunk.push(sentence);
        currentLength += sentence.length + 1;
    }

    // Add remaining content
    if (currentChunk.length > 0) {
        chunks.push(currentChunk.join(" "));
    }

    return chunks;
}

/**
 * Split text into sentences
 */
function splitIntoSentences(text: string): string[] {
    // Simple sentence splitting - handles most cases
    return text
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

/**
 * Get content for overlap from the end of current chunk
 */
function getOverlapContent(sentences: string[], overlapSize: number): string {
    let content = "";

    for (let i = sentences.length - 1; i >= 0; i--) {
        const potential = sentences[i] + (content ? " " + content : "");
        if (potential.length > overlapSize) {
            break;
        }
        content = potential;
    }

    return content;
}

// =============================================================================
// Batch Chunking
// =============================================================================

/**
 * Chunk multiple findings
 */
export function chunkFindings(findings: Finding[], options: ChunkingOptions): Chunk[] {
    return findings.flatMap((finding) => chunkFinding(finding, options));
}

/**
 * Generate unique chunk ID
 */
export function generateChunkId(prefix: string): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
}



