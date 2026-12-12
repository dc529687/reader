const LEVELS = {
  1: {
    name: "Simple",
    guidance:
      "Use very simple, everyday words suitable for a 4th-grade reader. Keep sentences short, clear, concrete, and easy to follow. Avoid rare words or jargon.",
    topics: [
      "a sunny morning at a small harbor",
      "baking bread in a warm kitchen",
      "watching clouds drift over a green valley",
      "a stray dog finding a friendly bakery",
      "growing tomatoes in a backyard garden",
      "a sudden summer rainstorm in the park",
      "riding a bicycle along a quiet river path",
      "building a wooden treehouse with simple tools",
      "a lighthouse keeper polishing the glass lamp",
      "birds gathering seeds before winter arrives",
      "camping under bright stars by a lake",
      "a busy farmer market on Saturday morning",
      "folding paper boats to sail down a stream",
      "visiting a quiet library on a snowy day",
      "repairing an old clock on a kitchen table",
      "a train rolling past golden wheat fields",
    ],
  },
  2: {
    name: "Everyday",
    guidance:
      "Use natural, conversational, everyday adult vocabulary like a clear popular magazine or travel book. Use varied sentence lengths that flow smoothly and naturally.",
    topics: [
      "how street food markets shape a city neighborhood",
      "the quiet craft of restoring vintage mechanical watches",
      "why ocean currents warm coastal towns far to the north",
      "how bridges are engineered to flex in strong winds",
      "the surprising history of coffeehouses as meeting places",
      "how migratory songbirds navigate thousands of miles at night",
      "designing small public parks that feel calm and spacious",
      "the art of mapmaking before satellite photography",
      "why sourdough starters taste different in different regions",
      "how glassblowers shape molten sand with breath and gravity",
      "the hidden tunnels and water pipes beneath modern cities",
      "how timber framing kept old barns standing for centuries",
      "the science of why desert nights turn cold so quickly",
      "how bookbinders stitch pages to open flat for decades",
      "the rhythm of cargo ships moving through mountain canals",
      "why coastal fog sustains giant redwood forests",
    ],
  },
  3: {
    name: "Standard",
    guidance:
      "Use crisp, engaging journalistic and nonfiction prose at a high-school to college-entry reading level (similar to National Geographic or The Atlantic). Use vivid, accurate vocabulary and coherent multi-sentence paragraphs.",
    topics: [
      "the acoustics of historic concert halls and why wood ages their sound",
      "how bioluminescent organisms communicate in the midnight ocean zone",
      "the logistics and diplomacy behind global undersea fiber-optic cables",
      "how urban heat islands alter local wind and rainfall patterns",
      "the evolution of astronomical instruments from brass astrolabes to interferometers",
      "why alpine glaciers preserve centuries of atmospheric chemistry",
      "the behavioral economics of queueing and perceived waiting time",
      "how volcanic ash soils enabled dense ancient Mediterranean agriculture",
      "the architectural ingenuity of passive cooling in arid courtyard homes",
      "how pollinators perceive ultraviolet patterns invisible to human eyes",
      "the transition from celestial navigation to atomic-clock satellite positioning",
      "why boreal forests act as massive seasonal regulators of planetary carbon",
      "the history of standardized time zones following transcontinental railways",
      "how coral reefs engineer calm coastal lagoons out of turbulent surf",
      "the cognitive psychology of spatial memory and mental landmarks",
      "how medieval guilds organized apprenticeship and quality standards",
    ],
  },
  4: {
    name: "Advanced",
    guidance:
      "Use sophisticated collegiate and analytical prose with precise, nuanced vocabulary, well-structured subordinate clauses, and substantive ideas suitable for serious essays or academic reviews.",
    topics: [
      "the epistemic limits of statistical forecasting in complex adaptive systems",
      "how monetary standards reshaped sovereign credibility in the nineteenth century",
      "the interplay between neuroplasticity and bilingual executive control",
      "architectural vernacular as an index of regional climate and material scarcity",
      "the historiography of maritime cartography during early global trade",
      "how thermodynamic constraints govern metabolic scaling across ecosystems",
      "the tension between algorithmic optimization and institutional resilience",
      "semantic drift in legal terminology across common-law jurisdictions",
      "how paleoclimatology reconstructs abrupt Holocene shifts from sediment cores",
      "the aesthetics of restraint in modernist typography and editorial layout",
      "collective action problems in the stewardship of transboundary aquifers",
      "how optical microscopy transformed cellular pathology and diagnostic certainty",
      "the political economy of infrastructure maintenance versus monumental construction",
      "why distributed consensus protocols trade latency against fault tolerance",
      "the role of patronage networks in early modern scientific academies",
      "how acoustic ecology measures biodiversity in recovering wetlands",
    ],
  },
  5: {
    name: "Erudite",
    guidance:
      "Use rich, scholarly, literary, and graduate-level vocabulary with intricate yet lucid syntax, elevated diction, and intellectual rigor, while remaining completely coherent and readable.",
    topics: [
      "the phenomenological dialectic between perceptual immediacy and retrospective narration",
      "philological methods for adjudicating textual variants in palimpsest manuscripts",
      "the ontological status of mathematical structures in contemporary philosophy of science",
      "baroque counterpoint as an architectural negotiation of dissonance and resolution",
      "how jurisprudential formalism confronts technological obsolescence and interpretive ambiguity",
      "the historiographical reappraisal of late antique urban continuity across the Levant",
      "epistemic humility and Bayesian calibration under non-stationary empirical regimes",
      "the interplay of iconography, civic ritual, and political legitimation in Renaissance republics",
      "how stochastic resonance illuminates nonlinear signal transduction in sensory biology",
      "the hermeneutic paradox of translating idiomatic cadence without domesticating alterity",
      "cosmological fine-tuning debates and the methodological boundaries of anthropic inference",
      "the rhetoric of aphorism from classical Stoic notebooks to Enlightenment moralists",
      "how archival silences circumscribe quantitative reconstruction in economic history",
      "the aesthetic taxonomy of sublime terror versus pastoral composure in eighteenth-century criticism",
      "institutional isomorphism and the bureaucratization of artisanal knowledge",
      "the topology of memory palaces in early modern treatises on mnemonics",
    ],
  },
};

const ANGLES = [
  "Write as a grounded, vivid nonfiction piece.",
  "Write as an observant essay that moves from a concrete detail to a broader insight.",
  "Write as a lucid narrative exploration with concrete sensory details.",
  "Write as a clear, cohesive informative passage with smooth transitions between sentences.",
];

const AI_MODELS = [
  "@cf/ibm-granite/granite-4.0-h-micro",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
];

function randomIndex(length) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % length;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

function extractText(result) {
  if (!result) return "";
  if (typeof result === "string") return result;
  if (typeof result.response === "string") return result.response;
  const choice = result.choices?.[0];
  if (typeof choice?.message?.content === "string") {
    return choice.message.content;
  }
  if (typeof choice?.text === "string") {
    return choice.text;
  }
  return "";
}

function cleanParagraphs(rawText) {
  if (!rawText || typeof rawText !== "string") return [];

  // Strip reasoning tags, markdown code blocks, and headings
  let text = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\r\n/g, "\n")
    .trim();

  const rawBlocks = text
    .split(/\n\s*\n+/)
    .map((block) =>
      block
        .replace(/^#+\s*/gm, "")
        .replace(/^[-*•\d.)]+\s+/gm, "")
        .replace(/[*_`~]/g, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean);

  // Drop accidental conversational preambles/postscripts like "Here are three paragraphs..."
  const filtered = rawBlocks.filter((block, idx) => {
    const words = block.split(/\s+/).filter(Boolean);
    if (words.length < 18) return false;
    if (
      idx === 0 &&
      /^(here (is|are)|sure[,!.]|certainly[,!.]|below (is|are)|paragraph \d)/i.test(
        block
      )
    ) {
      return false;
    }
    return true;
  });

  // Ensure each paragraph ends cleanly on a sentence boundary if slightly truncated
  return filtered.map((p) => {
    if (/[.!?]["')\]]?$/.test(p)) return p;
    const lastBoundary = Math.max(
      p.lastIndexOf(". "),
      p.lastIndexOf("! "),
      p.lastIndexOf("? "),
      p.lastIndexOf(".")
    );
    if (lastBoundary > p.length * 0.6) {
      return p.slice(0, lastBoundary + 1).trim();
    }
    return `${p}.`;
  });
}

async function handleGenerate(request, env) {
  const startedAt = Date.now();
  let levelNum = 3;
  let paragraphCount = 3;

  try {
    if (request.method === "POST") {
      const contentLength = Number(request.headers.get("content-length") || "0");
      if (contentLength > 4096) {
        return jsonResponse({ error: "Request body too large" }, 413);
      }
      const contentType = request.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const rawBody = await request.text();
        if (rawBody.length > 4096) {
          return jsonResponse({ error: "Request body too large" }, 413);
        }
        if (rawBody.trim()) {
          const parsed = JSON.parse(rawBody);
          if (parsed && parsed.level !== undefined) {
            levelNum = Number(parsed.level);
          }
          if (parsed && parsed.paragraphs !== undefined) {
            paragraphCount = Number(parsed.paragraphs);
          }
        }
      }
    } else if (request.method === "GET") {
      const url = new URL(request.url);
      if (url.searchParams.has("level")) {
        levelNum = Number(url.searchParams.get("level"));
      }
      if (url.searchParams.has("paragraphs")) {
        paragraphCount = Number(url.searchParams.get("paragraphs"));
      }
    } else {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "generate_bad_request",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonResponse({ error: "Invalid request payload" }, 400);
  }

  levelNum = Math.min(5, Math.max(1, Math.round(Number.isFinite(levelNum) ? levelNum : 3)));
  paragraphCount = Math.min(
    3,
    Math.max(1, Math.round(Number.isFinite(paragraphCount) ? paragraphCount : 3))
  );

  const config = LEVELS[levelNum];
  const topic = config.topics[randomIndex(config.topics.length)];
  const angle = ANGLES[randomIndex(ANGLES.length)];

  if (!env.AI) {
    console.log(
      JSON.stringify({
        event: "generate_no_ai_binding",
        level: levelNum,
      })
    );
    return jsonResponse({
      source: "fallback",
      level: levelNum,
      levelName: config.name,
      topic,
      paragraphs: [],
    });
  }

  const systemPrompt =
    "You generate original, coherent English reading passages for a speed-reading trainer. " +
    "Output ONLY clean prose paragraphs separated by a blank line. " +
    "Never include a title, heading, bullet list, numbering, markdown formatting, or introductory/concluding commentary.";

  const userPrompt =
    `Write ${paragraphCount} coherent paragraphs (about 65 to 85 words per paragraph) about ${topic}. ` +
    `${angle} ` +
    `Vocabulary level (${config.name}): ${config.guidance} ` +
    `Make every sentence flow smoothly and complete the final sentence cleanly.`;

  let lastError = null;

  for (const model of AI_MODELS) {
    try {
      const result = await env.AI.run(model, {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 460,
        temperature: 0.85,
      });

      const raw = extractText(result);
      const paragraphs = cleanParagraphs(raw);
      const wordCount = paragraphs.reduce(
        (sum, p) => sum + p.split(/\s+/).filter(Boolean).length,
        0
      );

      if (paragraphs.length > 0 && wordCount >= 45) {
        console.log(
          JSON.stringify({
            event: "generate_ok",
            model,
            level: levelNum,
            topic,
            paragraphs: paragraphs.length,
            wordCount,
            latencyMs: Date.now() - startedAt,
          })
        );
        return jsonResponse({
          source: "ai",
          model,
          level: levelNum,
          levelName: config.name,
          topic,
          paragraphs,
        });
      }

      lastError = `insufficient_prose (${wordCount} words)`;
      console.error(
        JSON.stringify({
          event: "generate_low_quality",
          model,
          level: levelNum,
          wordCount,
        })
      );
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          event: "generate_model_error",
          model,
          level: levelNum,
          error: lastError,
        })
      );
    }
  }

  return jsonResponse({
    source: "fallback",
    level: levelNum,
    levelName: config.name,
    topic,
    paragraphs: [],
    reason: lastError || "ai_unavailable",
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return jsonResponse({
        ok: true,
        service: "reader",
        aiBinding: Boolean(env.AI),
      });
    }

    if (url.pathname === "/api/generate") {
      return handleGenerate(request, env);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};
