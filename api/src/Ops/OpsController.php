<?php
declare(strict_types=1);

namespace App\Ops;

use App\Config;
use App\MigrationError;
use App\MigrationRecordError;
use App\Migrator;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;

final class OpsController
{
    /** @param \Closure():\PDO $pdoFactory */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        private readonly string $migrationsDir,
    ) {
    }

    public function migrate(Request $request): Response
    {
        $expected = (string) $this->config->get('deploy_token');
        $given = $request->header('X-Deploy-Token');
        if ($expected === '' || $given === null || !hash_equals($expected, $given)) {
            throw new HttpError(403, 'FORBIDDEN', '許可されていません');
        }
        $migrator = new Migrator(($this->pdoFactory)(), $this->migrationsDir);
        try {
            $applied = $migrator->run();
        } catch (MigrationRecordError $e) {
            throw new HttpError(500, 'MIGRATION_NOT_RECORDED', $e->migrationFile);
        } catch (MigrationError $e) {
            throw new HttpError(500, 'MIGRATION_FAILED', $e->migrationFile !== '' ? $e->migrationFile : $e->getMessage());
        }
        return Response::json(['applied' => $applied, 'version' => $migrator->currentVersion()]);
    }
}
