# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Credits

The landing page hero's glowing 3D head is built from the **"Infinite, 3D
Head Scan" by Lee Perry-Smith**, courtesy of
[Infinite-Realities](http://www.ir-ltd.net/) (originally published via
[triplegangers.com](https://www.triplegangers.com)), as shipped in
[three.js's own examples](https://github.com/mrdoob/three.js/tree/master/examples/models/gltf/LeePerrySmith).
Only the raw geometry is used (no baked textures) to drive a custom point
cloud / wireframe / fresnel-glow look.

Licensed under a
[Creative Commons Attribution 3.0 Unported License](https://creativecommons.org/licenses/by/3.0/)
(CC BY 3.0) - see `public/models/LICENSE-LeePerrySmith.txt` for the exact
notice. Attribution is also shown in the site's footer.

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
