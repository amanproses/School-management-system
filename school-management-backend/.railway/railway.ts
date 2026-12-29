import { defineRailway, mysql, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const MySQL = mysql("MySQL", { region: "sin", volume: { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "sin", sizeMB: 500 } });
  MySQL.deploy = { multiRegionConfig: { sin: { numReplicas: 1 } }, startCommand: "docker-entrypoint.sh mysqld --innodb-use-native-aio=0 --disable-log-bin --performance_schema=0 --innodb-buffer-pool-size=1G" };
  MySQL.networking = { privateNetworkEndpoint: "mysql" };
  const uploads = volume("backend-uploads", { region: "sin", sizeMB: 500 });
  const backend = service("backend", {
    build: { buildEnvironment: "V3", builder: "RAILPACK", buildCommand: "npm run build" },
    // Both commands are safe to repeat. The seed adds the first Super Admin when its variables are set.
    preDeploy: "node dist/database/cli.js migrate && node dist/database/cli.js seed",
    start: "node dist/server.js",
    healthcheck: "/api/v1/health/ready",
    healthcheckTimeout: 120,
    volumeMounts: { "/data": uploads },
    replicas: { "sin": 1 },
  });

  return project("school-management-system", {
    variables: { managed: false },
    resources: [backend, MySQL, uploads],
  });
});
