/**
 * CisoAI Skill Loading Test
 * 
 * Validates that skills are loaded correctly from all directories.
 * Run with: npx ts-node test-skills.ts
 */

import { Skills, type AssessmentType } from "../../skills";

async function testSkillLoading() {
    console.log("🔧 CisoAI Skill Loading Test\n");
    console.log("=".repeat(50));

    // Step 1: Initialize skills
    console.log("\n📚 Step 1: Loading skills...\n");
    await Skills.init();

    // Step 2: List all loaded skills
    const allSkills = Skills.list();
    console.log("\n📋 Step 2: Loaded Skills:\n");
    allSkills.forEach((skill, idx) => {
        console.log(`  ${idx + 1}. ${skill.displayTitle}`);
        console.log(`     ID: ${skill.id}`);
        console.log(`     Category: ${skill.category}`);
        console.log(`     Source: ${skill.source}`);
        console.log(`     Tokens: ~${skill.tokenEstimate}`);
        console.log("");
    });

    // Step 3: Test skill selection for each assessment type
    const assessmentTypes: AssessmentType[] = [
        "external-vapt",
        "internal-vapt",
        "web-app-pentest",
        "api-pentest",
        "mobile-pentest",
        "cloud-audit",
        "red-team",
        "code-review"
    ];

    console.log("\n🎯 Step 3: Skill Selection by Assessment Type:\n");
    console.log("=".repeat(50));

    for (const type of assessmentTypes) {
        const selected = Skills.selectForAssessment({
            type,
            target: "https://example.com",
            scope: ["*.example.com"]
        }, 8);

        console.log(`\n📌 ${type}:`);
        selected.forEach((s, idx) => {
            console.log(`  ${idx + 1}. ${s.skill.displayTitle} (score: ${s.score})`);
        });
    }

    // Step 4: Test cached system prompt generation
    console.log("\n\n📦 Step 4: Cached System Prompt Generation:\n");
    console.log("=".repeat(50));

    const testSkills = Skills.selectForAssessment({
        type: "web-app-pentest",
        target: "https://example.com",
        scope: ["*.example.com"]
    }, 5);

    const basePrompt = "You are CISOai, an expert security analyst.";
    const { prompt, cacheBreakpoints } = Skills.buildCachedSystemPrompt(
        testSkills.map(s => s.skill),
        basePrompt
    );

    console.log(`\n  Total prompt length: ${prompt.length.toLocaleString()} characters`);
    console.log(`  Estimated tokens: ~${Math.ceil(prompt.length / 4).toLocaleString()}`);
    console.log(`  Cache breakpoints: ${cacheBreakpoints.length} (max 4 allowed)`);
    console.log(`  Breakpoint positions: ${cacheBreakpoints.join(", ")}`);

    // Summary
    console.log("\n\n✅ Test Complete!");
    console.log("=".repeat(50));
    console.log(`  Total skills loaded: ${allSkills.length}`);
    console.log(`  Custom skills: ${allSkills.filter(s => s.source === 'custom').length}`);
    console.log(`  Builtin skills: ${allSkills.filter(s => s.source === 'anthropic').length}`);
    console.log(`  Categories covered: ${new Set(allSkills.map(s => s.category)).size}`);
}

// Run test
testSkillLoading().catch(console.error);
