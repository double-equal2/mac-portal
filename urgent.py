"""Keyword check for urgent cases. No AI involved."""
import json

FLAGS = json.load(open("red_flags.json"))

def is_urgent(text, self_marked):
    return self_marked or any(f.lower() in text.lower() for f in FLAGS)
