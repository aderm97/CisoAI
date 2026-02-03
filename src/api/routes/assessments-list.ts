import { Hono } from "hono";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../core/db.js";
import { Skills } from "../../agents/skills.js";
import { verifyAuth } from "../middleware/auth.js";
import { getUser, sendError, ApiError } from "./_shared.js";

const assessmentsList = new Hono();

assessmentsList.get("/skills", verifyAuth, (c) => {
    const skills = Skills.list();
    return c.json({
        count: skills.length,
        skills: skills.map(s => ({
            id: s.id,
            name: s.displayTitle,
            description: s.description,
            category: s.category,
            tags: s.tags,
            source: s.source,
            tokenEstimate: s.tokenEstimate,
        })),
    });
});

assessmentsList.get("/assessment/types", verifyAuth, (c) => {
    const types = [
        { id: "external-vapt", name: "External VAPT", description: "External vulnerability assessment", defaultSkillCount: 5 },
        { id: "internal-vapt", name: "Internal VAPT", description: "Internal network assessment", defaultSkillCount: 5 },
        { id: "web-app-pentest", name: "Web App Pentest", description: "Web application penetration test", defaultSkillCount: 3 },
        { id: "api-security", name: "API Security", description: "API security assessment", defaultSkillCount: 2 },
        { id: "threat-model", name: "Threat Model", description: "Threat modeling session", defaultSkillCount: 2 },
        { id: "red-team", name: "Red Team", description: "Adversarial simulation", defaultSkillCount: 8 },
    ];
    return c.json({ types });
});

assessmentsList.get("/assessment/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    try {
        const assessment = await prisma.assessment.findFirst({
            where: { id, organizationId: user.organizationId },
            include: { findings: true, organization: true }
        });
        if (!assessment) throw new ApiError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        return c.json(assessment);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Error fetching assessment");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to retrieve assessment");
    }
});

assessmentsList.get("/assessments", async (c) => {
    const user = getUser(c);
    const list = await prisma.assessment.findMany({
        where: { organizationId: user.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 50
    });
    return c.json(list);
});

export default assessmentsList;
