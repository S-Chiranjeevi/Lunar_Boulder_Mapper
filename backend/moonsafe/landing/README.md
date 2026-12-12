# MoonSafe Joint Landing Advisor (`moonsafe.landing`)

Combines deterministic YOLOv8 + `RiskGrid` spatial screening with multimodal
Gemini Vision inspection so both models jointly decide candidate lunar landing
areas (`screening_only: true`).

- **ML role**: Scans spatial landing footprints across the scene, counts
  enclosed and rim-buffer boulders, evaluates `RiskGrid` cell hazards, scores
  each candidate (`ml_score` `0..100`), and enforces boulder safety vetoes.
- **Gemini role**: Inspects an annotated NAC overview plus clean zoomed crops of
  top candidates (`gemini_score` `0..100`), evaluates crater rims, steep walls,
  shadows, and ejecta roughness, and can veto or down-rank boulder-free hazards.
- **Consensus**: Combines `ml_weight * ml_score + (1 - ml_weight) * gemini_score`
  while preserving hard vetoes from either side. Missing API keys fail clearly
  (`503 gemini_not_configured`) without fabricating output.
