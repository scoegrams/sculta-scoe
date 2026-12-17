hurdles/ 
It isn't text-to-3D by itself, and it isn't magic. The idea is sound, but how much it's worth to you depends on what you make.

**What it is.** Sculta is a small engine that turns a short script into an exact, solid 3D model. You get a file ready to 3D print or open in Blender, plus a preview, in milliseconds. It has no AI inside. When you type "make me a keychain," an LLM like me has to write the script first, and I wrote the scripts you've seen so far. The app only runs them.

**Where the value is.**
- **Reliable output for an LLM.** Generic AI 3D tools produce lumpy meshes that often have holes and are hard to edit. Here the model has to pass a watertight check, so it comes out as a clean solid you can print. Changing a number gives a predictable change.
- **Fast iteration.** A build takes about 20–50 ms. An agent can write, check, fix and re-run in one pass.
- **Real exports.** It writes STEP (real CAD), STL, 3MF and GLB, with no heavy Blender install behind it.
- **Editable results.** The output is a script you can tweak, not a frozen blob.

**What's overhyped or limited.**
- **No organic shapes.** It can't make characters, faces, creatures, fabric or hair. It does badges, signs, vases, gears, enclosures and stylized props.
- **No built-in prompt-to-model.** You need an LLM in the loop. Quality depends on how well it writes the script, and complex pieces still take rounds of fixing.
- **Not a Blender replacement.** There's no sculpting, rigging, animation or real texturing. The "replaces Blender" claims in the README only apply to the narrow task of generating geometry headlessly for agents.
- **The README benchmarks are the authors' own.** I haven't verified them.

**What I added.** The Studio UI is mine and isn't part of the project: the 3D viewer, the timeline, the shader editor and the chrome theme. It makes the engine nicer to use by hand, but it doesn't change what the engine can do.

**For you as a designer.** It's useful if you want printable or CNC-ready parts such as merch, signage or props. If you want Meshy-style "describe a creature" results, this isn't that tool. Tell me what you want to make and I can tell you whether it's a good fit.