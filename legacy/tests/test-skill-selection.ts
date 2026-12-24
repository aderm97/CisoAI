/**
 * Test improved skill selection
 */

import { Skills, type AssessmentContext } from "../../skills.js";

async function testSkillSelection() {
    await Skills.init();

    console.log("=== Testing Context-Aware Skill Selection ===\n");

    // Test 1: Web app without source access (should exclude code review)
    console.log("1. Web App Pentest (NO source access):");
    const webNoSource = Skills.selectForAssessment({
        type: "web-app-pentest" as any,
        target: "http://testphp.vulnweb.com/",
        scope: ["testphp.vulnweb.com"]
    }, 8);

    webNoSource.forEach((s, i) => {
        console.log(`   ${i + 1}. ${s.skill.displayTitle} (score: ${s.score})`);
    });
    console.log(`   Total: ${webNoSource.length} skills\n`);

    // Check if code review was excluded
    const hasCodeReview = webNoSource.some(s =>
        s.skill.displayTitle.toLowerCase().includes("code review"));
    console.log(`   Code Review included: ${hasCodeReview ? "YES (bug!)" : "NO (correct!)"}\n`);

    // Test 2: Web app WITH source access
    console.log("2. Web App Pentest (WITH source code access):");
    const webWithSource = Skills.selectForAssessment({
        type: "web-app-pentest" as any,
        target: "http://test.com/",
        scope: ["test.com"],
        constraints: ["source code access available", "repository access"]
    }, 8);

    webWithSource.forEach((s, i) => {
        console.log(`   ${i + 1}. ${s.skill.displayTitle} (score: ${s.score})`);
    });
    console.log(`   Total: ${webWithSource.length} skills\n`);

    // Test 3: API-focused assessment
    console.log("3. API Security Assessment:");
    const apiTest = Skills.selectForAssessment({
        type: "web-app-pentest" as any,
        target: "https://api.example.com/",
        scope: ["api.example.com", "rest endpoints", "graphql"],
    }, 8);

    apiTest.forEach((s, i) => {
        console.log(`   ${i + 1}. ${s.skill.displayTitle} (score: ${s.score})`);
    });
    console.log(`   Total: ${apiTest.length} skills\n`);

    // Check if API skills got bonus
    const hasApiSkill = apiTest.some(s =>
        s.skill.displayTitle.toLowerCase().includes("api") ||
        s.reason.includes("api"));
    console.log(`   API skills boosted: ${hasApiSkill ? "YES (correct!)" : "NO (bug!)"}\n`);
}

testSkillSelection().catch(console.error);
