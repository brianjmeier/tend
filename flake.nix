{
  description = "Tend — gardens of agents";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      packages = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system: {
        default = nixpkgs.legacyPackages.${system}.callPackage ./nix/package.nix {
          lib = nixpkgs.lib.extend (_: lib: {
            maintainers = { brianjmeier = import ./nix/maintainer.nix; } // lib.maintainers;
          });
        };
      });

      devShells = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          isLinux = pkgs.stdenv.hostPlatform.isLinux;
          linuxDeps = pkgs.lib.optionals isLinux [
            pkgs.pkg-config
            pkgs.openssl
            pkgs.gtk3
            pkgs.webkitgtk_4_1
            pkgs.libsoup_3
            pkgs.glib
            pkgs.glib-networking
            pkgs.gsettings-desktop-schemas
            pkgs.cairo
            pkgs.gdk-pixbuf
            pkgs.pango
            pkgs.harfbuzz
            pkgs.librsvg
            pkgs.libayatana-appindicator
            pkgs.xdg-utils
            pkgs.libnotify
            pkgs.dbus
            pkgs.xvfb-run
            pkgs.fontconfig
            pkgs.dejavu_fonts
          ];
          linuxLibs = pkgs.lib.optionals isLinux [
            pkgs.openssl
            pkgs.gtk3
            pkgs.webkitgtk_4_1
            pkgs.libsoup_3
            pkgs.glib
            pkgs.libayatana-appindicator
            pkgs.librsvg
          ];
        in
        {
          default = pkgs.mkShell {
            nativeBuildInputs = [
              pkgs.bun
              pkgs.rustc
              pkgs.cargo
              pkgs.clippy
              pkgs.rustfmt
              pkgs.git
              pkgs.gnutar
              pkgs.gzip
              pkgs.openssh
              pkgs.procps
              pkgs.coreutils
              pkgs.bash
            ] ++ linuxDeps;

            buildInputs = linuxLibs;

            shellHook = pkgs.lib.optionalString isLinux ''
              export GIO_MODULE_DIR="${pkgs.glib-networking}/lib/gio/modules"
              export XDG_DATA_DIRS="${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
              export LD_LIBRARY_PATH="${pkgs.lib.makeLibraryPath linuxLibs}''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
              export FONTCONFIG_FILE="${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; }}"
            '';
          };
        });
    };
}
