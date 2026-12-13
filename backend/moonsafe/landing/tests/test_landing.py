"""Unit tests for moonsafe.landing spatial extraction, Gemini client, and joint vetoes."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

_REPO_ROOT = Path(__file__).resolve().parents[4]
_BACKEND_ROOT = _REPO_ROOT / "backend"
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from moonsafe.landing import (  # noqa: E402
    AdaptionThresholdClient,
    GeminiAdvisorError,
    GeminiLandingClient,
    GeminiNotConfiguredError,
    analyze_joint_landing_zones,
    extract_ml_landing_candidates,
    fuse_ml_and_gemini_decisions,
    recommend_thresholds_for_vehicle,
    render_landing_briefing_png,
)


def _sample_metadata(*, frame: str = "image_px") -> dict:
    meta = {
        "image_id": "nac_test",
        "source_image_id": "M123L",
        "width_px": 400,
        "height_px": 400,
        "gsd_x_m_per_px": 0.5,
        "gsd_y_m_per_px": 0.5,
        "coverage": "valid",
        "coordinate_frame": frame,
        "image_to_lunar": None,
    }
    if frame == "lunar_local_m":
        meta["image_to_lunar"] = {
            "type": "affine_2d",
            "units": "m",
            "matrix": [[0.5, 0.0, 1000.0], [0.0, -0.5, 2000.0], [0.0, 0.0, 1.0]],
            "reliable": True,
        }
    return meta


def _fake_gemini_transport(payload_dict: dict):
    def _transport(url, body, headers, timeout):  # type: ignore[no-untyped-def]
        return {
            "candidates": [
                {
                    "content": {
                        "parts": [{"text": json.dumps(payload_dict)}],
                    }
                }
            ]
        }

    return _transport


class JointLandingAdvisorTests(unittest.TestCase):
    def test_ml_extraction_ranks_boulder_free_region_above_hazardous_clusters(self) -> None:
        meta = _sample_metadata()
        # Crowd top-left quadrant (0..200, 0..200) with boulders; leave bottom-right clear.
        detections = [
            {
                "detection_id": f"d_{i}",
                "bbox_px": [30.0 + (i % 4) * 35.0, 30.0 + (i // 4) * 35.0, 38.0 + (i % 4) * 35.0, 38.0 + (i // 4) * 35.0],
                "confidence": 0.8,
                "estimated_size_m": 4.0,
            }
            for i in range(12)
        ]
        risk_grid = {
            "cell_size_m": 20.0,
            "coordinate_frame": "image_px",
            "cells": [
                {"cell_id": "c_tl", "x": 100.0, "y": 100.0, "bounds": [0.0, 0.0, 200.0, 200.0], "class": "unsafe"},
                {"cell_id": "c_br", "x": 300.0, "y": 300.0, "bounds": [200.0, 200.0, 400.0, 400.0], "class": "safe"},
            ],
        }
        ml = extract_ml_landing_candidates(meta, detections, risk_grid, pad_diameter=20.0, unit="m", num_candidates=4)
        self.assertEqual(len(ml["candidates"]), 4)
        top = ml["candidates"][0]
        self.assertGreater(top["center_px"][0], 180.0)
        self.assertGreater(top["center_px"][1], 180.0)
        self.assertEqual(top["boulders_inside"], 0)
        self.assertEqual(top["ml_verdict"], "clear")

    def test_gemini_crater_veto_overrides_ml_boulder_free_pick(self) -> None:
        ml_analysis = {
            "pad_diameter": 25.0,
            "unit": "m",
            "coordinate_frame": "lunar_local_m",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "ml_rank": 1,
                    "center_px": [100.0, 100.0],
                    "center_lunar_m": [1050.0, 1950.0],
                    "radius_px_x": 25.0,
                    "radius_px_y": 25.0,
                    "boulders_inside": 0,
                    "boulders_nearby_buffer": 0,
                    "max_boulder_size_m": None,
                    "cell_counts": {"safe": 4, "caution": 0, "unsafe": 0, "uncertain": 0},
                    "ml_verdict": "clear",
                    "ml_score": 98.0,
                },
                {
                    "candidate_id": "L2",
                    "ml_rank": 2,
                    "center_px": [280.0, 280.0],
                    "center_lunar_m": [1140.0, 1860.0],
                    "radius_px_x": 25.0,
                    "radius_px_y": 25.0,
                    "boulders_inside": 0,
                    "boulders_nearby_buffer": 1,
                    "max_boulder_size_m": None,
                    "cell_counts": {"safe": 3, "caution": 1, "unsafe": 0, "uncertain": 0},
                    "ml_verdict": "caution",
                    "ml_score": 84.0,
                },
            ],
        }
        gemini_resp = {
            "scene_terrain_summary": "Mare plain with steep fresh crater rim near L1.",
            "recommended_candidate_id": "L2",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "gemini_score": 18.0,
                    "verdict": "veto",
                    "terrain_type": "crater wall",
                    "slope_shadow_risk": "high",
                    "crater_hazard": "high",
                    "surface_roughness": "rough",
                    "visual_hazards": ["steep crater wall", "deep shadow"],
                    "reasoning": "Zero boulders detected, but L1 sits on a steep crater rim.",
                },
                {
                    "candidate_id": "L2",
                    "gemini_score": 90.0,
                    "verdict": "recommended",
                    "terrain_type": "flat mare",
                    "slope_shadow_risk": "low",
                    "crater_hazard": "low",
                    "surface_roughness": "smooth",
                    "visual_hazards": [],
                    "reasoning": "Uniform smooth mare regolith away from craters.",
                },
            ],
        }
        joint = fuse_ml_and_gemini_decisions(ml_analysis, gemini_resp, ml_weight=0.55)
        self.assertEqual(joint["ml_solo_winner_id"], "L1")
        self.assertEqual(joint["joint_winner_id"], "L2")
        self.assertTrue(joint["decision_changed_by_gemini"])
        self.assertEqual(joint["consensus_status"], "joint_recommended")

        l1 = next(c for c in joint["candidates"] if c["candidate_id"] == "L1")
        self.assertTrue(l1["gemini_veto"])
        self.assertEqual(l1["vetoed_by"], "gemini")
        self.assertEqual(l1["final_verdict"], "unsafe")
        self.assertLessEqual(l1["joint_score"], 39.0)

    def test_ml_unsafe_veto_blocks_optimistic_gemini_score(self) -> None:
        ml_analysis = {
            "pad_diameter": 25.0,
            "unit": "m",
            "coordinate_frame": "image_px",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "ml_rank": 1,
                    "center_px": [120.0, 120.0],
                    "boulders_inside": 5,
                    "cell_counts": {"safe": 0, "caution": 0, "unsafe": 2, "uncertain": 0},
                    "ml_verdict": "unsafe",
                    "ml_score": 15.0,
                }
            ],
        }
        gemini_resp = {
            "scene_terrain_summary": "Smooth-looking plain from overview scale.",
            "recommended_candidate_id": "L1",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "gemini_score": 92.0,
                    "verdict": "recommended",
                    "terrain_type": "mare",
                    "slope_shadow_risk": "low",
                    "crater_hazard": "low",
                    "surface_roughness": "smooth",
                    "visual_hazards": [],
                    "reasoning": "No large craters seen.",
                }
            ],
        }
        joint = fuse_ml_and_gemini_decisions(ml_analysis, gemini_resp, ml_weight=0.55)
        self.assertEqual(joint["consensus_status"], "no_mutually_safe_zone")
        self.assertTrue(joint["candidates"][0]["ml_veto"])
        self.assertEqual(joint["candidates"][0]["vetoed_by"], "ml")
        self.assertEqual(joint["candidates"][0]["final_verdict"], "unsafe")

    def test_missing_gemini_key_raises_without_fabricating_advice(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            img_path = Path(tmp) / "nac.png"
            Image.new("L", (400, 400), color=120).save(img_path)
            with patch.dict(os.environ, {"MOONSAFE_DISABLE_DOTENV": "1"}, clear=True):
                with self.assertRaises(GeminiNotConfiguredError):
                    analyze_joint_landing_zones(
                        image_path=str(img_path),
                        image_metadata=_sample_metadata(),
                        detections=[],
                        risk_grid=None,
                    )

    def test_full_joint_analysis_with_briefing_png_and_mock_transport(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            img_path = Path(tmp) / "nac.png"
            Image.new("I;16", (400, 400), color=18000).save(img_path)
            meta = _sample_metadata(frame="lunar_local_m")
            mock_gemini = {
                "scene_terrain_summary": "Gentle lunar regolith with minor cratering.",
                "recommended_candidate_id": "L1",
                "candidates": [
                    {
                        "candidate_id": f"L{i}",
                        "gemini_score": 88.0 - i * 4.0,
                        "verdict": "recommended" if i == 1 else "conditional",
                        "terrain_type": "mare",
                        "slope_shadow_risk": "low",
                        "crater_hazard": "low",
                        "surface_roughness": "smooth",
                        "visual_hazards": [],
                        "reasoning": "Clear pad",
                    }
                    for i in range(1, 5)
                ],
            }
            client = GeminiLandingClient(
                api_key="test-key",
                model="gemini-3.8-flash",
                transport=_fake_gemini_transport(mock_gemini),
            )
            result = analyze_joint_landing_zones(
                image_path=str(img_path),
                image_metadata=meta,
                detections=[],
                risk_grid=None,
                gemini_client=client,
            )
            self.assertTrue(result["screening_only"])
            self.assertEqual(result["consensus_status"], "joint_recommended")
            self.assertEqual(result["joint_winner_id"], "L1")
            self.assertEqual(result["gemini_model"], "gemini-3.8-flash")
            self.assertEqual(len(result["candidates"]), 4)
            self.assertIsNotNone(result["candidates"][0]["center_lunar_m"])

    def test_briefing_png_and_bad_json_handling(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            img_path = Path(tmp) / "nac.png"
            Image.new("L", (400, 400), color=140).save(img_path)
            ml = extract_ml_landing_candidates(_sample_metadata(), [], None)
            png_bytes = render_landing_briefing_png(str(img_path), [], ml["candidates"])
            self.assertTrue(png_bytes.startswith(b"\x89PNG"))

            bad_client = GeminiLandingClient(
                api_key="test-key",
                transport=lambda u, b, h, t: {"candidates": [{"content": {"parts": [{"text": "not-json"}]}}]},
            )
            with self.assertRaises(GeminiAdvisorError):
                bad_client.evaluate_candidates(png_bytes, _sample_metadata(), ml["candidates"])

    def test_recommend_thresholds_for_vehicle_clamps_and_derives_counts(self) -> None:
        mock_payload = {
            "vehicle_name": "Pragyan Rover (Chandrayaan-3)",
            "vehicle_type": "rover",
            "ground_clearance_m": 0.12,
            "caution_boulder_size_m": 0.28,
            "unsafe_boulder_size_m": 0.55,
            "max_density_per_100m2": 4.0,
            "min_detection_confidence": 0.35,
            "cell_size_m": 5.0,
            "assistant_reply": "Pragyan has ~0.12m clearance; cap safe boulders at 0.28m (unvalidated aid).",
        }
        client = GeminiLandingClient(
            api_key="test-key",
            model="gemini-2.5-flash",
            transport=_fake_gemini_transport(mock_payload),
        )
        res = recommend_thresholds_for_vehicle(
            "Pragyan Rover",
            history=[{"role": "user", "content": "Looking at south pole"}],
            gemini_client=client,
        )
        self.assertTrue(res["screening_only"])
        self.assertFalse(res["validated"])
        self.assertEqual(res["vehicle_type"], "rover")
        rec = res["recommended_thresholds"]
        self.assertEqual(rec["caution_boulder_size_m"], 0.28)
        self.assertEqual(rec["unsafe_boulder_size_m"], 0.55)
        self.assertEqual(rec["min_detection_confidence"], 0.35)
        self.assertEqual(rec["unsafe_boulder_count"], 1)

    def test_automatic_failover_to_second_gemini_api_key_on_429(self) -> None:
        calls: list[str] = []

        def _transport(url, body, headers, timeout):  # type: ignore[no-untyped-def]
            key = headers.get("x-goog-api-key", "")
            calls.append(key)
            if key == "key-one-exhausted":
                raise GeminiAdvisorError("Quota exceeded", upstream_status=429)
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "vehicle_name": "Vikram Lander",
                                            "vehicle_type": "lander",
                                            "ground_clearance_m": 0.5,
                                            "caution_boulder_size_m": 0.4,
                                            "unsafe_boulder_size_m": 0.8,
                                            "max_density_per_100m2": 3.0,
                                            "min_detection_confidence": 0.35,
                                            "cell_size_m": 10.0,
                                            "assistant_reply": "Switched to backup key cleanly.",
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

        with patch.dict(
            os.environ,
            {
                "MOONSAFE_DISABLE_DOTENV": "1",
                "GEMINI_API_KEY": "key-one-exhausted",
                "GEMINI_API_KEY_2": "key-two-healthy",
            },
            clear=True,
        ):
            client = GeminiLandingClient(model="gemini-2.5-flash", transport=_transport)
            res = recommend_thresholds_for_vehicle("Vikram Lander", gemini_client=client)
            self.assertEqual(calls, ["key-one-exhausted", "key-two-healthy"])
            self.assertEqual(res["vehicle_name"], "Vikram Lander")

    def test_adaption_threshold_client_parses_strict_json(self) -> None:
        captured_headers: list[dict[str, str]] = []

        def _transport(url, payload, headers, timeout_s):
            captured_headers.append(dict(headers))
            return {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "vehicle_name": "Pragyan Rover",
                                    "vehicle_type": "rover",
                                    "ground_clearance_m": 0.22,
                                    "caution_boulder_size_m": 0.25,
                                    "unsafe_boulder_size_m": 0.5,
                                    "max_density_per_100m2": 3.5,
                                    "min_detection_confidence": 0.25,
                                    "cell_size_m": 5.0,
                                    "assistant_reply": "Screening-only rover thresholds.",
                                }
                            )
                        }
                    }
                ]
            }

        with patch.dict(
            os.environ,
            {
                "MOONSAFE_DISABLE_DOTENV": "1",
                "ADAPTION_API_KEY": "pt_live_test_key",
                "ADAPTION_MODEL": "deepseek-v4-flash",
            },
            clear=True,
        ):
            client = AdaptionThresholdClient(transport=_transport)
            raw = client.recommend_vehicle_thresholds("Pragyan Rover")
            self.assertEqual(raw["vehicle_type"], "rover")
            self.assertEqual(client.model, "adaption/deepseek-v4-flash")
            self.assertEqual(captured_headers[0]["Authorization"], "Bearer pt_live_test_key")

    def test_adaption_landing_vision_evaluates_candidates(self) -> None:
        def _transport(url, payload, headers, timeout_s):
            return {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "scene_terrain_summary": "Smooth mare regolith near L1.",
                                    "recommended_candidate_id": "L1",
                                    "candidates": [
                                        {
                                            "candidate_id": "L1",
                                            "gemini_score": 88,
                                            "verdict": "recommended",
                                            "terrain_type": "smooth mare",
                                            "slope_shadow_risk": "low",
                                            "crater_hazard": "low",
                                            "surface_roughness": "smooth",
                                            "visual_hazards": [],
                                            "reasoning": "Flat, well-lit regolith.",
                                        }
                                    ],
                                }
                            )
                        }
                    }
                ]
            }

        with patch.dict(
            os.environ,
            {
                "MOONSAFE_DISABLE_DOTENV": "1",
                "ADAPTION_API_KEY": "pt_live_test_key",
                "ADAPTION_VISION_MODEL": "gemma-4-26b-a4b-it",
            },
            clear=True,
        ):
            client = AdaptionThresholdClient(transport=_transport)
            raw = client.evaluate_candidates(
                b"\x89PNG\r\n\x1a\n",
                {"width_px": 512, "height_px": 512},
                [
                    {
                        "candidate_id": "L1",
                        "center_px": [100, 100],
                        "ml_score": 90.0,
                        "ml_verdict": "clear",
                        "boulders_inside": 0,
                        "boulders_nearby_buffer": 0,
                        "max_boulder_size_m": 0.0,
                        "cell_counts": {"safe": 4, "caution": 0, "unsafe": 0, "uncertain": 0},
                    }
                ],
            )
            self.assertEqual(raw["recommended_candidate_id"], "L1")
            self.assertEqual(client.model, "adaption/gemma-4-26b-a4b-it")

    def test_autonomous_failsafe_parity_divert_and_hover_hold(self) -> None:
        # 1) <50% safe terrain overall, but L1 has >=50% safe cells -> AUTO_DIVERT_AND_THROTTLE_DOWN
        ml_divert = {
            "pad_diameter": 25.0,
            "unit": "m",
            "coordinate_frame": "image_px",
            "safe_terrain_pct": 35.0,
            "uncertain_scene": False,
            "uncertain_cell_pct": 0.0,
            "candidates": [
                {
                    "candidate_id": "L1",
                    "ml_rank": 1,
                    "center_px": [280.0, 280.0],
                    "center_lunar_m": [1140.0, 1860.0],
                    "boulders_inside": 0,
                    "cell_counts": {"safe": 4, "caution": 0, "unsafe": 0, "uncertain": 0},
                    "ml_verdict": "clear",
                    "ml_score": 94.0,
                }
            ],
        }
        gem_divert = {
            "scene_terrain_summary": "Rough cratered field with clear south-east shelf.",
            "recommended_candidate_id": "L1",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "gemini_score": 88.0,
                    "verdict": "recommended",
                    "terrain_type": "smooth mare shelf",
                    "slope_shadow_risk": "low",
                    "crater_hazard": "low",
                    "surface_roughness": "smooth",
                    "visual_hazards": [],
                    "reasoning": "Flat sunlit shelf clear of boulders.",
                }
            ],
        }
        res_divert = fuse_ml_and_gemini_decisions(ml_divert, gem_divert)
        self.assertEqual(res_divert["autonomous_action"], "AUTO_DIVERT_AND_THROTTLE_DOWN")
        self.assertIn("THROTTLE DOWN", res_divert["engine_throttle_advisory"])
        self.assertIsNotNone(res_divert["auto_selected_safe_zone"])
        self.assertEqual(res_divert["auto_selected_safe_zone"]["candidate_id"], "L1")

        # 2) Unsafe/uncertain scene with no >=50% safe candidate -> AUTO_THROTTLE_DOWN_HOVER_HOLD
        ml_hold = {
            "pad_diameter": 25.0,
            "unit": "m",
            "coordinate_frame": "image_px",
            "safe_terrain_pct": 12.0,
            "uncertain_scene": True,
            "uncertain_cell_pct": 60.0,
            "candidates": [
                {
                    "candidate_id": "L1",
                    "ml_rank": 1,
                    "center_px": [120.0, 120.0],
                    "boulders_inside": 4,
                    "cell_counts": {"safe": 0, "caution": 0, "unsafe": 2, "uncertain": 2},
                    "ml_verdict": "unsafe",
                    "ml_score": 20.0,
                }
            ],
        }
        gem_hold = {
            "scene_terrain_summary": "All terrain hazardous or obscured.",
            "recommended_candidate_id": "L1",
            "candidates": [
                {
                    "candidate_id": "L1",
                    "gemini_score": 25.0,
                    "verdict": "veto",
                    "terrain_type": "crater floor",
                    "slope_shadow_risk": "high",
                    "crater_hazard": "high",
                    "surface_roughness": "rough",
                    "visual_hazards": ["boulder field", "deep shadow"],
                    "reasoning": "Hazardous boulder concentration.",
                }
            ],
        }
        res_hold = fuse_ml_and_gemini_decisions(ml_hold, gem_hold)
        self.assertEqual(res_hold["autonomous_action"], "AUTO_THROTTLE_DOWN_HOVER_HOLD")
        self.assertIn("HOVER-HOLD", res_hold["engine_throttle_advisory"])
        self.assertIsNone(res_hold["auto_selected_safe_zone"])


if __name__ == "__main__":
    unittest.main()
