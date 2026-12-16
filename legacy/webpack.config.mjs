import path from "node:path";
import { fileURLToPath } from "node:url";
import HtmlWebpackPlugin from "html-webpack-plugin";
import CopyWebpackPlugin from "copy-webpack-plugin";
import bitableWebpackUtils from "@lark-opdev/block-bitable-webpack-utils";
import workboxWebpackPlugin from "workbox-webpack-plugin";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

const { BitableAppWebpackPlugin, opdevMiddleware } = bitableWebpackUtils;
const { GenerateSW } = workboxWebpackPlugin;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default (_env, argv) => {
  const production = argv.mode === "production";
  process.env.NODE_ENV = production ? "production" : "development";
  return {
    entry: path.resolve(__dirname, "src/main.tsx"),
    output: {
      path: path.resolve(__dirname, "dist"),
      filename: "assets/[name].[contenthash].js",
      chunkFilename: "assets/[name].[contenthash].js",
      publicPath: "auto",
      clean: true,
    },
    mode: production ? "production" : "development",
    devtool: production ? false : "cheap-module-source-map",
    resolve: {
      extensions: [".tsx", ".ts", ".jsx", ".js", ".json"],
      alias: { "@": path.resolve(__dirname, "src") },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: { loader: "ts-loader", options: { transpileOnly: true, configFile: "tsconfig.app.json" } },
        },
        {
          test: /\.css$/,
          use: [
            "style-loader",
            "css-loader",
            {
              loader: "postcss-loader",
              options: {
                postcssOptions: {
                  config: false,
                  plugins: [
                    tailwindcss({ config: path.resolve(__dirname, "tailwind.config.cjs") }),
                    autoprefixer(),
                  ],
                },
              },
            },
          ],
        },
        {
          test: /\.(png|jpe?g|svg|gif|webp|woff2?)$/i,
          type: "asset/resource",
          generator: { filename: "assets/[name].[contenthash][ext]" },
        },
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({ template: path.resolve(__dirname, "index.html"), inject: "body" }),
      new CopyWebpackPlugin({ patterns: [{ from: path.resolve(__dirname, "public"), to: "." }] }),
      new BitableAppWebpackPlugin({ open: false }),
      ...(production ? [new GenerateSW({
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [{ urlPattern: ({ request }) => request.mode === "navigate", handler: "NetworkOnly" }],
      })] : []),
    ],
    devServer: {
      port: 3000,
      host: "0.0.0.0",
      allowedHosts: "all",
      hot: true,
      historyApiFallback: true,
      headers: { "Access-Control-Allow-Origin": "*" },
      static: { directory: path.resolve(__dirname, "public"), publicPath: "/" },
      setupMiddlewares: (middlewares, devServer) => {
        middlewares.push(opdevMiddleware(devServer));
        return middlewares;
      },
    },
    performance: { hints: false },
  };
};
