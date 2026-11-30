---
title: Sketch·3D
slug: sketch3d
summary: A native iPad concept for turning Apple Pencil sketches into editable 3D forms.
stage: in-progress
status_note: Prototype · awaiting full iOS build
year: 2026
stack: SwiftUI, SceneKit, PencilKit, Apple Pencil, iPadOS
order: 2
---

## Problem

The fastest way to describe a form is often to draw it. Traditional 3D tools make that first gesture feel like a ceremony of cameras, primitives, and menus. Sketch·3D explores a more direct loop: draw a shape with Apple Pencil, choose how it should become volume, then keep iterating without losing the original stroke.

## Approach

The prototype is a native iPad app built around SwiftUI, SceneKit, and PencilKit. It treats the 2D stroke as a normalized data model rather than as a disposable bitmap. From that model, the app can explore extrusion, ribbon, and lathe-style conversions. The generated SceneKit geometry is non-destructive, so changing a parameter can regenerate the form instead of forcing a redraw from scratch.

## Architecture and workflow

PencilKit captures the gesture, a normalized stroke layer stores points and intent, and a geometry layer maps that representation into a SceneKit scene. Exporters are kept separate from editing so a future OBJ or image export cannot compromise the interactive model. The architecture leaves room for Apple Pencil Pro features, but those are capabilities to test on supported hardware rather than a promise that every feature is already available.

## Important decisions

Native frameworks are the point of the experiment. SwiftUI keeps the controls close to the platform, PencilKit preserves the quality of the input, and SceneKit offers a direct path to editable geometry. The project also keeps the app’s state explainable: an extrude is a choice applied to a stroke, not an opaque one-click AI result.

## Current result

The source is syntax-clean across the current Swift files and project configuration checks, but a full Xcode compile and TestFlight build are still pending. The app icon and device validation remain unfinished. This is a real prototype in progress, not a released iPad application.

## Lessons

Preserving the original gesture creates better creative affordances than flattening it early. It also makes debugging possible: when a mesh looks wrong, the input and transformation can be inspected independently.

## Next steps

The next milestone is an actual Xcode build on a supported environment, followed by Pencil input testing, geometry edge cases, and a small export loop. Those checks must pass before the project can be called shipped.
