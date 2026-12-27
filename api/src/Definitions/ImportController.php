<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;
use App\Places\Connections;

/**
 * 取り込みの API（写しを作る、差分を見る、選んで取り込む）。
 * 相手の定義についての応答には、相手の持ち主を示すものを入れない。
 */
final class ImportController
{
    public function __construct(
        private readonly Definitions $definitions,
        private readonly AccountController $auth,
        private readonly DefinitionController $definitionController,
        private readonly Connections $connections,
    ) {
    }

    public function copy(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        // 先に読むのは、見てよいかと、自分の定義かを確かめるためだけ。写しの内容は createCopy がロックの後に読む
        $other = $this->definitionController->visible(Ids::path($id), $viewerId);
        if ($other['owner_id'] === $viewerId) {
            throw new HttpError(409, 'OWN_DEFINITION', '自分の定義の写しは作れません');
        }
        try {
            $newId = $this->definitions->createCopy($viewerId, $other['id']);
        } catch (TooManyDefinitions) {
            throw DefinitionController::tooMany();
        } catch (SourceUnavailable) {
            throw DefinitionController::notFound();
        }
        $row = $this->definitions->find($newId) ?? throw DefinitionController::notFound();
        return Response::json(['definition' => $this->definitionController->detail($row, $viewerId)], 201);
    }

    public function diff(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        $mine = $this->definitionController->owned(Ids::path($id), $viewerId);
        $otherId = Ids::positive($request->query['other'] ?? null);
        if ($otherId === null) {
            throw self::invalid(['other' => '比べる定義を指定してください']);
        }
        if ($otherId === $mine['id']) {
            throw self::invalid(['other' => '同じ定義とは比べられません']);
        }
        $other = $this->definitionController->visible($otherId, $viewerId);
        // 結線で使っているポートのキー。表示のための読みなので、ロックなしでよい
        // （取り込みで実際に消すときは、Definitions::writeContent が、ロックの後に確かめ直す）
        $used = array_flip($this->connections->usedPortIds($mine['id']));
        $usedKeys = [];
        foreach ($mine['ports'] as $p) {
            if (isset($used[$p['id']])) {
                $usedKeys[] = $p['port_key'];
            }
        }
        return Response::json([
            'mine' => ['id' => $mine['id'], 'version' => $mine['version']],
            'other' => [
                'id' => $other['id'], 'version' => $other['version'], 'kind' => $other['kind'],
                'maker' => $other['maker'], 'model' => $other['model'], 'name' => $other['name'],
            ],
            'is_source' => $mine['source_definition_id'] === $other['id'],
            // 応答のポートには、行の id を出さない（定義の API の決まり）
            'diff' => DefinitionDiff::between(
                ['ports' => DefinitionController::publicPorts($mine['ports'])] + $mine,
                ['ports' => DefinitionController::publicPorts($other['ports'])] + $other,
                $usedKeys,
            ),
        ]);
    }

    public function merge(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        $mine = $this->definitionController->owned(Ids::path($id), $viewerId);
        $body = $request->json();

        $errors = [];
        $numbers = [];
        foreach (['version' => '版番号', 'other_id' => '取り込む定義', 'other_version' => '取り込む定義の版番号'] as $k => $label) {
            $v = $body[$k] ?? null;
            if (!is_int($v) || $v < 1) {
                $errors[$k] = "{$label}が正しくありません";
                continue;
            }
            $numbers[$k] = $v;
        }
        if (!isset($errors['other_id']) && $numbers['other_id'] === $mine['id']) {
            $errors['other_id'] = '同じ定義からは取り込めません';
        }
        if ($errors !== [] || count($numbers) !== 3) {
            throw self::invalid($errors);
        }

        $other = $this->definitionController->visible($numbers['other_id'], $viewerId);
        if ($mine['version'] !== $numbers['version']) {
            throw DefinitionController::versionConflict();
        }
        if ($other['version'] !== $numbers['other_version']) {
            throw new HttpError(409, 'OTHER_CHANGED', '取り込む定義が変更されています。差分を見直してください');
        }

        // 差分は、いまの 2 つの内容から計算し直して当てる（画面が送った差分は使わない）
        $input = DefinitionDiff::apply($mine, $other, $body);
        $isSource = $mine['source_definition_id'] === $other['id'];
        try {
            $updated = $this->definitions->replace($mine['id'], $numbers['version'], $input, $isSource ? $other['version'] : null);
        } catch (VersionConflict) {
            throw DefinitionController::versionConflict();
        } catch (KindInUse) {
            throw DefinitionController::kindInUse();
        } catch (PortInUse $e) {
            throw DefinitionController::portInUse($e);
        } catch (\OutOfBoundsException) {
            throw DefinitionController::notFound();
        }
        return Response::json(['definition' => $this->definitionController->detail($updated, $viewerId)]);
    }

    private function viewer(Request $request): int
    {
        return $this->auth->requireUser($request)['id'];
    }

    /** @param array<string,string> $fields */
    private static function invalid(array $fields): HttpError
    {
        return new HttpError(422, 'VALIDATION', '入力を確かめてください', $fields);
    }
}
