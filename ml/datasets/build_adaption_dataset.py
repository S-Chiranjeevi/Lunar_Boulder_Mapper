"""Build a curated MoonSafe instruction dataset and launch Adaption AutoScientist training."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from adaption import Adaption

DATASET_OUT = Path(__file__).resolve().parent / "moonsafe_lunar_advisor_sft.jsonl"

SYSTEM_PROMPT = (
    "You are MoonSafe's Planetary Landing & Traverse Threshold Engineer. "
    "Provide conservative, physically grounded lunar boulder-hazard screening thresholds "
    "and terrain interpretations. Always note that outputs are screening_only estimates."
)

VEHICLES: list[dict[str, Any]] = [
    {
        "vehicle_name": "Chandrayaan-3 Vikram Lander",
        "vehicle_type": "lander",
        "ground_clearance_m": 0.85,
        "caution_boulder_size_m": 0.45,
        "unsafe_boulder_size_m": 0.85,
        "max_density_per_100m2": 2.5,
        "min_detection_confidence": 0.25,
        "cell_size_m": 10.0,
        "assistant_reply": (
            "Chandrayaan-3 Vikram has ~0.85 m belly/nozzle clearance and a ~2.0 m leg span. "
            "Flagging boulders >= 0.45 m as caution and >= 0.85 m as unsafe with <= 2.5 rocks/100 m^2 "
            "protects touchdown pads; these remain unvalidated screening_only estimates."
        ),
    },
    {
        "vehicle_name": "Pragyan Lunar Rover",
        "vehicle_type": "rover",
        "ground_clearance_m": 0.22,
        "caution_boulder_size_m": 0.25,
        "unsafe_boulder_size_m": 0.50,
        "max_density_per_100m2": 3.5,
        "min_detection_confidence": 0.25,
        "cell_size_m": 5.0,
        "assistant_reply": (
            "Pragyan is a 6-wheeled ~26 kg rover with ~0.22 m ground clearance and ~0.9 m track width. "
            "Using 5 m grid cells with 0.25 m caution and 0.50 m unsafe thresholds screens out wheel-snagging "
            "blocks along traverse corridors (screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Apollo Lunar Module (LM)",
        "vehicle_type": "lander",
        "ground_clearance_m": 1.15,
        "caution_boulder_size_m": 0.60,
        "unsafe_boulder_size_m": 1.15,
        "max_density_per_100m2": 2.0,
        "min_detection_confidence": 0.30,
        "cell_size_m": 10.0,
        "assistant_reply": (
            "The Apollo LM descent stage has ~1.15 m engine-bell clearance and ~9.4 m diagonal footpad span. "
            "Boulders >= 1.15 m risk engine-skirt contact, while 0.60 m rocks warrant caution across 10 m cells "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Intuitive Machines Odysseus (Nova-C)",
        "vehicle_type": "lander",
        "ground_clearance_m": 0.70,
        "caution_boulder_size_m": 0.40,
        "unsafe_boulder_size_m": 0.70,
        "max_density_per_100m2": 2.0,
        "min_detection_confidence": 0.25,
        "cell_size_m": 10.0,
        "assistant_reply": (
            "Nova-C is a tall, narrow-footprint lander (~4.0 m tall, ~0.70 m lower clearance) sensitive to tilt. "
            "Tightening caution to 0.40 m and unsafe to 0.70 m at 2.0 rocks/100 m^2 reduces tip-over hazard "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Astrobotic Peregrine Lander",
        "vehicle_type": "lander",
        "ground_clearance_m": 0.65,
        "caution_boulder_size_m": 0.40,
        "unsafe_boulder_size_m": 0.65,
        "max_density_per_100m2": 2.5,
        "min_detection_confidence": 0.25,
        "cell_size_m": 10.0,
        "assistant_reply": (
            "Peregrine has ~0.65 m underbody clearance across four shock-absorbing legs. "
            "Setting 0.40 m caution and 0.65 m unsafe thresholds in 10 m cells screens touchdown hazards "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Chang'e-4 Yutu-2 Rover",
        "vehicle_type": "rover",
        "ground_clearance_m": 0.25,
        "caution_boulder_size_m": 0.25,
        "unsafe_boulder_size_m": 0.50,
        "max_density_per_100m2": 3.0,
        "min_detection_confidence": 0.25,
        "cell_size_m": 5.0,
        "assistant_reply": (
            "Yutu-2 uses a 6-wheel rocker-bogie suspension with ~0.25 m belly clearance. "
            "5 m grid cells with 0.25 m caution and 0.50 m unsafe limits isolate ejecta-field obstacles "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "NASA VIPER Rover",
        "vehicle_type": "rover",
        "ground_clearance_m": 0.35,
        "caution_boulder_size_m": 0.30,
        "unsafe_boulder_size_m": 0.55,
        "max_density_per_100m2": 4.0,
        "min_detection_confidence": 0.25,
        "cell_size_m": 5.0,
        "assistant_reply": (
            "VIPER's active-suspension 4-wheel chassis clears ~0.35 m obstacles in polar regolith. "
            "Setting 0.30 m caution, 0.55 m unsafe, and 5 m cells balances polar PSR access with safety "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "JAXA SLIM Lander",
        "vehicle_type": "lander",
        "ground_clearance_m": 0.55,
        "caution_boulder_size_m": 0.35,
        "unsafe_boulder_size_m": 0.55,
        "max_density_per_100m2": 2.5,
        "min_detection_confidence": 0.25,
        "cell_size_m": 10.0,
        "assistant_reply": (
            "SLIM uses a compact two-stage touchdown geometry with ~0.55 m clearance. "
            "0.35 m caution and 0.55 m unsafe thresholds screen pinpoint landing slopes conservatively "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Artemis Lunar Terrain Vehicle (LTV)",
        "vehicle_type": "rover",
        "ground_clearance_m": 0.45,
        "caution_boulder_size_m": 0.40,
        "unsafe_boulder_size_m": 0.75,
        "max_density_per_100m2": 4.5,
        "min_detection_confidence": 0.30,
        "cell_size_m": 5.0,
        "assistant_reply": (
            "The crewed/uncrewed Artemis LTV has ~0.45 m ground clearance and large compliant wheels. "
            "0.40 m caution and 0.75 m unsafe limits across 5 m cells screen high-speed traverse corridors "
            "(screening_only estimate)."
        ),
    },
    {
        "vehicle_name": "Blue Origin Blue Moon MK1",
        "vehicle_type": "lander",
        "ground_clearance_m": 1.30,
        "caution_boulder_size_m": 0.70,
        "unsafe_boulder_size_m": 1.30,
        "max_density_per_100m2": 2.0,
        "min_detection_confidence": 0.30,
        "cell_size_m": 12.0,
        "assistant_reply": (
            "Blue Moon MK1 is a heavy cargo lander with ~1.30 m engine clearance and wide stance. "
            "Using 12 m cells with 0.70 m caution and 1.30 m unsafe thresholds screens large landing pads "
            "(screening_only estimate)."
        ),
    },
]

QUERY_TEMPLATES = [
    "Recommend RiskGrid thresholds for {vehicle_name}.",
    "What MoonSafe boulder size and density limits should I use for {vehicle_name}?",
    "Configure lunar landing/traverse screening parameters for {vehicle_name} on LRO NAC 0.50 m/px imagery.",
    "Give strict JSON threshold settings for {vehicle_name}.",
    "Suggest safe vs unsafe boulder cutoffs and confidence threshold for {vehicle_name}.",
]

TERRAIN_QA: list[tuple[str, str]] = [
    (
        "Why does MoonSafe mark RiskGrid cells as 'uncertain' when GSD is missing or coverage is partial?",
        "Without calibrated ground sample distance (gsd_x_m_per_px, gsd_y_m_per_px) and valid image coverage, pixel bounding boxes cannot be converted to physical meters. MoonSafe marks those cells 'uncertain' instead of fabricating safe/unsafe ratings (screening_only: true).",
    ),
    (
        "How should I interpret a 0.50 m/px LRO NAC scan showing 998 boulders in a crater ejecta blanket?",
        "At 0.50 m/px, YOLOv8n + RiskGrid resolves meter-scale ejecta blocks. High counts like 998 boulders indicate dense secondary-crater ejecta; inspect 3x3 safer landing zones, lower min_detection_confidence to 0.25 for conservative screening, and verify shadows/slopes with Gemini Vision before planning a traverse (screening_only: true).",
    ),
    (
        "What is the difference between image_px and lunar_local_m coordinate frames in MoonSafe?",
        "image_px indexes detections directly in raster pixel coordinates when lunar georeferencing is unavailable, whereas lunar_local_m uses a verified local affine transform (image_to_lunar) to report meter-scale positions relative to the NAC frame. Neither is Earth lat/lon.",
    ),
    (
        "How does the rover traverse corridor check evaluate path safety?",
        "It samples RiskGrid cells and boulder footprints along a user-defined multi-waypoint corridor (default 5 m half-width), counting safe/caution/unsafe/uncertain cells and flagging boulders intersecting the rover clearance envelope (screening_only: true).",
    ),
]


def build_jsonl(path: Path) -> int:
    rows: list[dict[str, str]] = []
    for v in VEHICLES:
        completion_json = json.dumps(v, ensure_ascii=False)
        for tmpl in QUERY_TEMPLATES:
            rows.append(
                {
                    "prompt": f"{SYSTEM_PROMPT}\n\nReturn strict JSON only.\nUser query: {tmpl.format(vehicle_name=v['vehicle_name'])}",
                    "completion": completion_json,
                }
            )
    for q, a in TERRAIN_QA:
        rows.append(
            {
                "prompt": f"{SYSTEM_PROMPT}\n\nUser query: {q}",
                "completion": a,
            }
        )

    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    return len(rows)


def main() -> None:
    count = build_jsonl(DATASET_OUT)
    print(f"Wrote {count} curated MoonSafe training rows to {DATASET_OUT}")

    api_key = os.environ.get("ADAPTION_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("ADAPTION_API_KEY is required")

    client = Adaption(api_key=api_key)
    uploaded = client.datasets.upload_file(str(DATASET_OUT))
    print("Uploaded dataset:", uploaded.dataset_id)

    client.datasets.run(
        uploaded.dataset_id,
        column_mapping={"prompt": "prompt", "completion": "completion"},
    )
    print("Waiting for adaptive data processing...")
    client.datasets.wait_for_completion(uploaded.dataset_id)

    print("Augmenting dataset with Adaption (domain_rows=400, general_rows=100)...")
    aug = client.datasets.augment(
        uploaded.dataset_id,
        domain_rows=400,
        general_rows=100,
    )
    print("Augment response:", aug)
    client.datasets.wait_for_completion(uploaded.dataset_id)

    print("Launching AutoScientist training on google/gemma-4-31B-it...")
    run = client.autoscientist.create(
        dataset_id=uploaded.dataset_id,
        model="google/gemma-4-31B-it",
        training_method="instruction",
        data_format="instruction",
        column_mapping={"prompt": "prompt", "completion": "completion"},
        max_iterations=3,
    )
    print("AutoScientist run created:", run)


if __name__ == "__main__":
    main()
