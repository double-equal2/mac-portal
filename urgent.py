"""Keyword check for urgent cases. No AI involved."""
import json

with open("red_flags.json", encoding="utf-8") as _f:
    FLAGS = json.load(_f)

def is_urgent(text, self_marked):
    return self_marked or any(f.lower() in text.lower() for f in FLAGS)
