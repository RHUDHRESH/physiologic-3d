"""Export a paired render montage for two fixed tiers per pillar."""
from pathlib import Path

from .protocol import iter_rows, load_png


def verification_grid(eval_path, output_dir):
    import matplotlib.pyplot as plt

    rows = {}
    for row in iter_rows(eval_path):
        key = row["pillar_id"], row["difficulty_level"]
        if key[1] in (1, 5):
            rows.setdefault(key, row)
        if len(rows) == 8:
            break
    if len(rows) != 8:
        raise ValueError("Verification grid requires examples from every pillar at tiers 1 and 5")
    fig, axs = plt.subplots(4, 4, figsize=(13, 7.6), layout="constrained")
    fig.suptitle("Render verification: raw and overlay views of the same scenes", fontsize=16, fontweight="bold")
    titles = ("Tier 1 · RGB", "Tier 1 · Overlay", "Tier 5 · RGB", "Tier 5 · Overlay")
    for col, title in enumerate(titles):
        axs[0, col].set_title(title, fontsize=11)
    for pillar in range(1, 5):
        for offset, tier in ((0, 1), (2, 5)):
            row = rows[pillar, tier]
            for step, field in enumerate(("raw_images", "som_images")):
                ax = axs[pillar - 1, offset + step]
                ax.imshow(load_png(row[field][0]))
                ax.set_xlabel(f"P{pillar} · Seed {row['seed']} · Frame 1", fontsize=9)
                ax.set(xticks=[], yticks=[])
                for spine in ax.spines.values():
                    spine.set_visible(False)
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    for ext in ("png", "pdf"):
        fig.savefig(output / f"render_verification_grid.{ext}", dpi=300, bbox_inches="tight")
    return fig


if __name__ == "__main__":
    import matplotlib
    matplotlib.use("Agg")
    verification_grid(Path("data/physiologic_eval_500.parquet"), Path("figures"))
