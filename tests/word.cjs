const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  cp = require("node:child_process");
const out = path.join(__dirname, "../test-results");
fs.mkdirSync(out, { recursive: true });
const model = {
  banner: "Borrador · Ejemplo",
  issues: [],
  blocks: [
    { type: "title", r: [{ s: "ACTA DE DIRECTORIO N.º 24" }] },
    {
      type: "p",
      r: [
        { s: "En la ciudad de Asunción se reúne el directorio de " },
        { s: "Lapacho del Sur S.A.", b: true },
        { s: ". Se considera la compra de una camioneta Toyota Hilux." },
      ],
    },
    { type: "head", r: [{ s: "RESOLUCIÓN. " }] },
    {
      type: "p",
      r: [{ s: "Se aprueba la compra. Firman las personas presentes." }],
    },
  ],
  signatures: [
    ["Ana Ejemplo", "Presidenta"],
    ["Carlos Prueba", "Director"],
  ],
};
(async () => {
  const { makeWord } = await import("../src/word.js");
  for (const [name, m] of [
    [
      "word-54-lines.docx",
      {
        layoutCheck: Array.from(
          { length: 54 },
          (_, i) => "Línea " + String(i + 1).padStart(2, "0"),
        ).join("\n"),
      },
    ],
    ["word-representative.docx", model],
    [
      "word-long-title.docx",
      {
        ...model,
        blocks: [
          {
            type: "title",
            r: [
              {
                s: "ACTA DE DIRECTORIO DE LA SOCIEDAD LAPACHO DEL SUR SOCIEDAD ANÓNIMA NÚMERO VEINTICUATRO",
              },
            ],
          },
          ...model.blocks.slice(1),
        ],
      },
    ],
  ]) {
    const file = path.join(out, name);
    fs.writeFileSync(file, Buffer.from(await makeWord(m).arrayBuffer()));
    const get = (n) =>
        cp.execFileSync("unzip", ["-p", file, n], { encoding: "utf8" }),
      doc = get("word/document.xml"),
      settings = get("word/settings.xml"),
      rels = get("word/_rels/document.xml.rels"),
      types = get(
        "[Content_Types].xml".replace("[", "\\[").replace("]", "\\]"),
      );
    for (const fragment of [
      'w:w="12240" w:h="18722"',
      'w:top="3572" w:right="680" w:bottom="1247" w:left="2665"',
      'w:header="720" w:footer="720" w:gutter="0"',
      'w:line="556" w:lineRule="exact"',
      'w:keepNext w:val="0"',
      'w:widowControl w:val="0"',
      'w:spacing w:val="-3"',
      "<w:i/>",
      '<w:cols w:num="1"',
    ])
      assert(doc.includes(fragment), fragment);
    assert(settings.includes("<w:mirrorMargins/>"));
    assert(settings.includes('w:val="708"'));
    assert(settings.includes('<w:autoHyphenation w:val="0"/>'));
    assert(rels.includes("/settings"));
    assert(types.includes("wordprocessingml.settings+xml"));
    assert(
      !/<w:(tbl|headerReference|footerReference|titlePg|pageBreakBefore\/>)/.test(
        doc,
      ),
    );
    if (m.layoutCheck) {
      assert.equal((doc.match(/<w:br\/>/g) || []).length, 53);
      assert.equal((doc.match(/<w:p>/g) || []).length, 1);
    } else {
      assert.equal((doc.match(/<w:p>/g) || []).length, 2);
      assert(!doc.includes("<w:br/>"));
      assert(doc.includes("BORRADOR · EJEMPLO"));
      assert(doc.includes("<w:b/><w:i/>"));
      assert(doc.includes('w:leader="hyphen" w:pos="8895"'));
      assert(doc.includes("<w:tab/>"));
      assert(doc.indexOf("<w:tabs>") < doc.indexOf("<w:spacing w:before="));
    }
  }
  console.log("Word geometry and package assertions passed");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
