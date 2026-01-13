#!/usr/bin/env python3
"""
Batch process all PDF files in dgi_pdfs folder to extract price data.
Uses the extract_to_csv.py script with --batch-dir option.
"""
import subprocess
import logging
from pathlib import Path

# Configure logging
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
_log = logging.getLogger(__name__)


def main():
    # Paths
    script_dir = Path(__file__).parent
    pdf_dir = script_dir / "dgi_pdfs"
    output_dir = script_dir / "output_data"

    # Ensure output directory exists
    output_dir.mkdir(exist_ok=True)

    _log.info(f"Processing all PDFs from: {pdf_dir}")
    _log.info(f"Output directory: {output_dir}")

    try:
        # Run extract_to_csv.py with batch-dir option
        result = subprocess.run(
            [
                "python",
                "extract_to_csv.py",
                "--batch-dir",
                str(pdf_dir),
                "--output",
                str(output_dir),
                "--save-json",
            ],
            cwd=script_dir,
            capture_output=False,  # Show output in real-time
            text=True,
            timeout=7200,  # 2 hours total timeout
        )

        if result.returncode == 0:
            _log.info("✅ Batch processing completed successfully!")
        else:
            _log.error(
                f"❌ Batch processing failed with return code {result.returncode}"
            )

    except subprocess.TimeoutExpired:
        _log.error("⏱️  Batch processing timed out after 2 hours")
    except Exception as e:
        _log.error(f"❌ Error during batch processing: {e}")


if __name__ == "__main__":
    main()
