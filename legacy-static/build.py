#!/usr/bin/env python3
"""
Root wrapper for ingestion/build.py
Delegates execution directly to ingestion/build.py
"""
import sys
from pathlib import Path

# Add ingestion directory to sys.path
INGESTION_DIR = Path(__file__).resolve().parent / "ingestion"
sys.path.insert(0, str(INGESTION_DIR))

import build as ingestion_build

if __name__ == "__main__":
    ingestion_build.main()
