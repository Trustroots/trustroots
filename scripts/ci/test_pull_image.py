"""Exercise the pull order without needing a Docker daemon."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class PullImageTest(unittest.TestCase):
    image = "example/app:1@sha256:" + "a" * 64
    mirror = "mirror.gcr.io"

    def run_pull(self, successful_image):
        with tempfile.TemporaryDirectory() as directory:
            docker = Path(directory) / "docker"
            docker.write_text(
                '#!/bin/sh\necho "$@" >> "$LOG"\necho progress\n'
                '[ "$2" = "$SUCCESS" ]\n'
            )
            docker.chmod(0o755)
            log = Path(directory) / "log"
            result = subprocess.run(
                ["bash", Path(__file__).with_name("pull-image.sh"), self.image, self.mirror],
                env=dict(os.environ, PATH=directory + ":" + os.environ["PATH"],
                         LOG=str(log), SUCCESS=successful_image),
                capture_output=True,
                text=True,
            )
            return result, log.read_text().splitlines()

    def test_prefers_hub(self):
        result, calls = self.run_pull(self.image)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout.strip(), self.image)
        self.assertEqual(calls, ["pull " + self.image])

    def test_falls_back_with_same_digest(self):
        fallback = self.mirror + "/" + self.image
        result, calls = self.run_pull(fallback)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout.strip(), fallback)
        self.assertEqual(calls, ["pull " + self.image, "pull " + fallback])

    def test_both_pulls_failed(self):
        result, calls = self.run_pull("")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertEqual(len(calls), 2)
