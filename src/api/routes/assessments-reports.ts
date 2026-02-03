import { Hono } from "hono";
import { logger } from "../../lib/logger.js";

const assessmentsReports = new Hono();

assessmentsReports.get("/assessment/:id/report", async (c) => {
    const id = c.req.param("id");
    const format = c.req.query("format") === "markdown" ? "markdown" : "html";
    try {
        const { Reporter } = await import("../../agents/reporter.js");
        const content = format === "html" ? await Reporter.generateHtmlReport(id) : await Reporter.generateMarkdownReport(id);
        const fileName = format === "html" ? `report-${id}.html` : `report-${id}.md`;
        return c.text(content, 200, { "Content-Type": format === "html" ? "text/html" : "text/markdown", "Content-Disposition": `inline; filename="${fileName}"` });
    } catch (err: any) {
        logger.error({ err, id }, "Failed to generate report");
        return c.json({ error: "Failed to generate report", details: err.message }, 500);
    }
});

export default assessmentsReports;
