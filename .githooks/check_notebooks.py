"""Stop a commit if a staged Jupyter notebook still has cell outputs.

Notebooks save the results of every cell that was run: tables of data, file
paths, error messages, sometimes tokens. Those results would be published
with the code. This check looks at the staged version of each notebook and
stops the commit if any code cell has outputs or a run number.

To fix: in Jupyter, choose Edit > Clear Outputs of All Cells, save, and stage
the notebook again. This check never changes your files itself.
"""
import json
import subprocess
import sys


def staged_notebooks():
    """Names of notebooks added or changed in this commit."""
    names = subprocess.run(
        ["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR"],
        capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    return [n for n in names if n.endswith(".ipynb")]


def has_outputs(name):
    """True if the staged copy of the notebook has any saved results."""
    staged_text = subprocess.run(
        ["git", "show", f":{name}"], capture_output=True, text=True, check=True,
    ).stdout
    notebook = json.loads(staged_text)
    for cell in notebook.get("cells", []):
        if cell.get("cell_type") != "code":
            continue
        if cell.get("outputs") or cell.get("execution_count") is not None:
            return True
    return False


def main():
    with_outputs = [n for n in staged_notebooks() if has_outputs(n)]
    if with_outputs:
        print("Notebook check: these notebooks still have cell outputs:")
        for name in with_outputs:
            print(f"  {name}")
        print("  Clear all outputs in Jupyter, save, stage again.")
        return 1
    print("Notebook check: clean.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
