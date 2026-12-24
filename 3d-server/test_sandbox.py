"""Prueft die statische Skript-Pruefung (blender/cad_sandbox.py) ohne Blender: python test_sandbox.py"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "blender"))
sys.path.insert(0, HERE)
import blender_runner  # noqa: E402
import cad_sandbox  # noqa: E402

GUT = [
    "import bpy, math, random\nfor _ in range(3):\n    x = math.sin(random.random())",
    "import bpy\nc = bpy.data.curves.new(name='x', type='FONT')",
    "from math import pi, cos\ndef ring(r, h=2.0):\n    return [cos(pi * i) * r for i in range(8)]\nring(3, h=1)",
    "try:\n    a = 1 / 0\nexcept ZeroDivisionError as e:\n    a = 0",
]
SCHLECHT = [
    "import os", "from os import path", "import random as r", "import random\nrandom._x", "from random import _x",
    "import math\nmath.__dict__", "match 1:\n    case int(real=c):\n        pass", "def __f__():\n    pass",
    "def f(__a):\n    pass", "dict(__a=1)", "open('x')", "eval('1')", "'{0}'.format(1)", "class A:\n    pass",
    "import bpy\nbpy.ops.wm", "import bpy\nb = bpy",
]
fehler = 0
for code, soll in [(c, True) for c in GUT] + [(c, False) for c in SCHLECHT]:
    try:
        cad_sandbox.check(code)
        ist = True
    except cad_sandbox.ScriptError:
        ist = False
    ok = ist == soll
    fehler += not ok
    print("ok    " if ok else "FEHLER", "erlaubt " if soll else "gesperrt", repr(code)[:70])
os.environ["SUPABASE_SERVICE_KEY"] = "test"
ok = "SUPABASE_SERVICE_KEY" not in blender_runner._clean_env()  # noqa: SLF001
fehler += not ok
print("ok    " if ok else "FEHLER", "Blender-Umgebung ohne Schluessel")
sys.exit(1 if fehler else 0)
