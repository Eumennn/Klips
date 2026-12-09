"""The setup app's page: checks that need no window (python -m unittest tests.test_installer)."""
import ast
import pathlib
import re
import unittest

SRC = pathlib.Path(__file__).resolve().parent.parent / "installer.py"


def installer_html():
    tree = ast.parse(SRC.read_text(encoding="utf-8"))
    return next(ast.literal_eval(n.value) for n in tree.body
                if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "INSTALLER_HTML")


class InstallerPageTest(unittest.TestCase):
    def test_option_rows_without_a_switch_do_not_stop_the_script(self):
        # A row without data-switch made the loop throw, and everything after it (Continue too)
        # was never wired up: the setup app sat on its first page.
        html = installer_html()
        rows = re.findall(r'<div class="opt"[^>]*>', html)
        self.assertTrue(rows)
        if any("data-switch" not in r for r in rows):
            self.assertIn("if (!sw) return;", html)

    def test_chromium_browsers_are_sent_to_the_store(self):
        html = installer_html()
        self.assertIn('id="store-btn"', html)
        self.assertIn("api().open_store()", html)
        self.assertIn("chromewebstore.google.com/detail/fdednbmgodbelkbeapeboibkodpmpmid", SRC.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
