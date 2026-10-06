import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({plugins:[react(),tailwindcss()],resolve:{alias:{"@base-ui/react":"/Users/brianmeier/dev/tend/node_modules/@base-ui/react",react:"/Users/brianmeier/dev/tend/node_modules/react","react-dom":"/Users/brianmeier/dev/tend/node_modules/react-dom","lucide-react":"/Users/brianmeier/dev/tend/node_modules/lucide-react"}},build:{outDir:"../preview",emptyOutDir:true}});
