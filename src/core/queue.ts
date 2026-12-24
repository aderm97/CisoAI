import { Queue } from "bullmq";
import { type ExecutorConfig } from "../agents/executor-types.js";

// Connection options for BullMQ (reusing the existing Redis connection)
const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6380"),
};

/**
 * Assessment Queue
 * Handles asynchronous execution of security assessments.
 */
export const assessmentQueue = new Queue<ExecutorConfig>("assessment-queue", {
    connection,
    defaultJobOptions: {
        attempts: 3,
        backoff: {
            type: "exponential",
            delay: 1000,
        },
        removeOnComplete: true,
        removeOnFail: false,
    },
});

/**
 * Add an assessment to the queue
 */
export async function enqueueAssessment(config: ExecutorConfig) {
    const job = await assessmentQueue.add(`assessment-${config.sessionId}`, config);
    console.log(`[Queue] Enqueued assessment job: ${job.id} (Session: ${config.sessionId})`);
    return job;
}

/**
 * Schedule a recurring assessment
 */
export async function scheduleAssessment(config: ExecutorConfig, cron: string) {
    const jobId = `scheduled-${config.target}-${config.sessionId}`;
    const job = await assessmentQueue.add(jobId, config, {
        repeat: {
            pattern: cron,
        },
    });
    console.log(`[Queue] Scheduled recurring assessment: ${jobId} (Cron: ${cron})`);
    return job;
}




