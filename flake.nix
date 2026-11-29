{
  description = "cli-overleaf: CLI de Overleaf para la terminal y para agentes, sin servidores intermedios";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    let
      sistemas = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      paraTodos = f: nixpkgs.lib.genAttrs sistemas (sistema: f nixpkgs.legacyPackages.${sistema} sistema);
    in
    {
      packages = paraTodos (
        pkgs: sistema:
        let
          # La CLI entera: `src/` con la librería de Overleaf dentro (viene de package-lock.json, sin red).
          overleaf = pkgs.buildNpmPackage {
            pname = "cli-overleaf";
            version = (builtins.fromJSON (builtins.readFile ./package.json)).version;
            src = ./.;
            nodejs = pkgs.nodejs_22;
            npmDepsHash = "sha256-W77P/zN4kmOkv7m+L85xSWatiAA0IK4Duy8AT0u6fxY=";
            npmFlags = [ "--ignore-scripts" ];
            # Solo lo que necesita el programa; `ws` (las pruebas) va en devDependencies.
            npmInstallFlags = [ "--omit=dev" ];
            dontNpmBuild = true;

            nativeBuildInputs = [ pkgs.makeWrapper ];

            installPhase = ''
              runHook preInstall
              mkdir -p $out/lib/cli-overleaf $out/bin
              cp -r package.json src node_modules $out/lib/cli-overleaf/
              makeWrapper ${pkgs.nodejs_22}/bin/node $out/bin/overleaf \
                --add-flags "$out/lib/cli-overleaf/src/overleaf.mjs"
              runHook postInstall
            '';

            meta = {
              description = "Leer, escribir, compilar y revisar proyectos de Overleaf desde la terminal";
              homepage = "https://github.com/PabloPC05/cli-overleaf";
              license = pkgs.lib.licenses.mit;
              mainProgram = "overleaf";
              platforms = pkgs.lib.platforms.all;
            };
          };
        in
        {
          inherit overleaf;
          default = overleaf;
        }
      );

      apps = paraTodos (
        pkgs: sistema:
        let
          overleaf = {
            type = "app";
            program = "${self.packages.${sistema}.overleaf}/bin/overleaf";
          };
        in
        {
          inherit overleaf;
          default = overleaf;
        }
      );
    };
}
