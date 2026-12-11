# Local dataset storage

`raw/nuscenes/` contains authorized dataset download; `processed/` manifests; `cache/` regenerable; `exports/` results. All data subdirectories are gitignored (except .gitkeep). Do not commit or redistribute nuScenes or reference labels. Loader reads sample-level metadata from `v1.0-mini/` and sensor files under `samples/`. Real data not included. `sample_annotation.json` is never read by annotation runtime adapter. Ground truth evaluation happens offline in benchmarks only.
